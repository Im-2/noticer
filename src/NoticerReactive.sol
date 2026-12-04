// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {AbstractReactive} from "reactive-lib/base/AbstractReactive.sol";
import {ISystemContract} from "reactive-lib/interfaces/ISystemContract.sol";

/// @notice The guard. Watches one timelock from Reactive Lasna and asks one NoticerVault to exit before a
/// dangerous change can execute.
/// @dev An operation is "open" while its state is Watching or ExitRequested. Only Cancelled or CallExecuted
/// closes it: a full exit does not, so a later deposit is still guarded.
contract NoticerReactive is AbstractReactive {
    enum State {
        None,
        Watching,
        ExitRequested,
        Closed
    }

    struct Op {
        State state;
        bool overflow; // tracked beyond MAX_TIMED, treated as due at once
        uint256 eta;
        uint256 exitAt;
        uint256 slot; // position + 1 in `_timed` or `_overflow`
    }

    /// @notice A call the owner considers harmless (when its value is 0).
    struct Rule {
        address target;
        bytes4 selector;
        bool hasCeiling;
        uint256 ceiling; // maximum for the first uint256 argument
    }

    struct Allowed {
        bool listed;
        bool hasCeiling;
        uint256 ceiling;
    }

    uint256 public constant MAX_TIMED = 8;
    uint256 public constant RETRY_GAP = 30;
    uint256 public constant MIN_NEAR_WINDOW = 150; // longer than the Cron100 interval
    uint64 public constant EXIT_GAS = 600_000;
    uint64 public constant DRILL_GAS = 500_000;

    // Cron emitter and topics: dev.reactive.network/subscriptions
    address public constant CRON = 0x0000000000000000000000000000000000fffFfF;
    uint256 public constant CRON10 = 0x04463f7c1651e6b9774d7f85c85bb94654e3c46ca79b0c16fb16d4183307b687;
    uint256 public constant CRON100 = 0xb49937fb8970e19fd46d48f7e3fb00d659deac0347f79cd7cb542f0fc1503c70;

    uint256 internal constant CALL_SCHEDULED =
        uint256(keccak256("CallScheduled(bytes32,uint256,address,uint256,bytes,bytes32,uint256)"));
    uint256 internal constant CALL_EXECUTED = uint256(keccak256("CallExecuted(bytes32,uint256,address,uint256,bytes)"));
    uint256 internal constant CANCELLED = uint256(keccak256("Cancelled(bytes32)"));
    uint256 internal constant EXITED = uint256(keccak256("Exited(bytes32,uint256,uint256)"));
    uint256 internal constant DEPOSITED = uint256(keccak256("Deposited(uint256,uint256)"));
    uint256 internal constant DRILL_REQUESTED = uint256(keccak256("DrillRequested(uint256)"));

    address public immutable owner;
    uint256 public immutable originChainId;
    address public immutable timelock;
    uint256 public immutable margin;
    uint256 public immutable nearWindow;

    address public vault;
    /// @notice True after an exit left no shares, until the next deposit.
    bool public fundsOut;
    /// @notice A dangerous operation executed while funds may still have been inside.
    bool public emergency;
    bytes32 public emergencyOp;
    uint256 public lastExitSentAt;
    uint256 public exitAttempts;
    /// @notice Cron topic currently subscribed, or 0.
    uint256 public cronTopic;

    mapping(bytes32 id => Op) public ops;
    mapping(bytes32 key => Allowed) public allowed;
    bytes32[] internal _timed;
    bytes32[] internal _overflow;

    event Classified(bytes32 indexed id, uint256 index, address target, bytes4 selector, bool dangerous);
    event Armed(bytes32 indexed id, uint256 exitAt);
    event ExitSent(bytes32 indexed id, uint256 attempt);
    event StoodDown(bytes32 indexed id);
    event ExecutedBeforeExit(bytes32 indexed id);
    event FundsOut(bytes32 indexed id);
    event CronChanged(uint256 topic);

    error NotOwner();
    error VaultAlreadySet();
    error ZeroAddress();
    error NearWindowTooShort(uint256 nearWindow);

    constructor(uint256 originChainId_, address timelock_, uint256 margin_, uint256 nearWindow_, Rule[] memory rules_)
        payable {
        if (timelock_ == address(0)) revert ZeroAddress();
        if (nearWindow_ < MIN_NEAR_WINDOW) revert NearWindowTooShort(nearWindow_);
        owner = msg.sender;
        originChainId = originChainId_;
        timelock = timelock_;
        margin = margin_;
        nearWindow = nearWindow_;
        for (uint256 i; i < rules_.length; ++i) {
            Rule memory r = rules_[i];
            allowed[ruleKey(r.target, r.selector)] = Allowed(true, r.hasCeiling, r.ceiling);
        }
        _watch(timelock_, CALL_SCHEDULED);
        _watch(timelock_, CANCELLED);
        _watch(timelock_, CALL_EXECUTED);
    }

    function setVault(address vault_) external {
        if (msg.sender != owner) revert NotOwner();
        if (vault != address(0)) revert VaultAlreadySet();
        if (vault_ == address(0)) revert ZeroAddress();
        vault = vault_;
        _watch(vault_, EXITED);
        _watch(vault_, DEPOSITED);
        _watch(vault_, DRILL_REQUESTED);
        _tryExit(_hasUnrequestedDue());
        _syncCron();
    }

    function react(LogRecord calldata log) external onlySystem {
        if (log.contractAddress == CRON) {
            if (log.chainId != block.chainid || (log.topic0 != CRON10 && log.topic0 != CRON100)) return;
            _tryExit(_hasUnrequestedDue());
        } else if (log.chainId != originChainId) {
            return;
        } else if (log.contractAddress == timelock) {
            if (log.topic0 == CALL_SCHEDULED) _onScheduled(log);
            else if (log.topic0 == CANCELLED) _onCancelled(bytes32(log.topic1));
            else if (log.topic0 == CALL_EXECUTED) _onExecuted(bytes32(log.topic1));
        } else if (log.contractAddress == vault) {
            if (log.topic0 == EXITED) _onExited(bytes32(log.topic1), log.data);
            else if (log.topic0 == DEPOSITED) _onDeposited();
            else if (log.topic0 == DRILL_REQUESTED) _onDrill(log.topic1);
        }
        _syncCron();
    }

    function coverDebt() external {
        _coverDebt();
    }

    function ruleKey(address target, bytes4 selector) public pure returns (bytes32) {
        return keccak256(abi.encode(target, selector));
    }

    function timedOps() external view returns (bytes32[] memory) {
        return _timed;
    }

    function overflowOps() external view returns (bytes32[] memory) {
        return _overflow;
    }

    /// @notice Fail closed: anything not explicitly listed is dangerous.
    function isDangerous(address target, uint256 value, bytes memory data) public view returns (bool) {
        if (value != 0 || data.length < 4) return true;
        Allowed memory rule = allowed[ruleKey(target, bytes4(data))];
        if (!rule.listed) return true;
        if (!rule.hasCeiling) return false;
        if (data.length < 36) return true;
        uint256 firstArg;
        assembly {
            firstArg := mload(add(data, 36))
        }
        return firstArg > rule.ceiling;
    }

    // --- event handlers ---

    function _onScheduled(LogRecord calldata log) private {
        bytes32 id = bytes32(log.topic1);
        (address target, uint256 value, bytes memory data,, uint256 delay) =
            abi.decode(log.data, (address, uint256, bytes, bytes32, uint256));
        bool dangerous = isDangerous(target, value, data);
        emit Classified(id, log.topic2, target, data.length < 4 ? bytes4(0) : bytes4(data), dangerous);

        // A cancelled operation can be scheduled again under the same id.
        if (ops[id].state == State.Closed) delete ops[id];
        // A harmless call never downgrades an operation, and a tracked one is not armed twice.
        if (!dangerous || ops[id].state != State.None) return;

        Op storage op = ops[id];
        op.state = State.Watching;
        if (delay > type(uint64).max) delay = type(uint64).max;
        op.eta = block.timestamp + delay;
        op.exitAt = delay <= margin ? block.timestamp : op.eta - margin;
        if (_timed.length < MAX_TIMED) {
            _timed.push(id);
            op.slot = _timed.length;
        } else {
            op.overflow = true;
            op.exitAt = block.timestamp;
            _overflow.push(id);
            op.slot = _overflow.length;
        }
        emit Armed(id, op.exitAt);
        if (op.exitAt <= block.timestamp) _tryExit(true);
    }

    function _onCancelled(bytes32 id) private {
        if (!_close(id)) return;
        emit StoodDown(id);
    }

    function _onExecuted(bytes32 id) private {
        if (!_close(id) || fundsOut) return;
        emergency = true;
        emergencyOp = id;
        emit ExecutedBeforeExit(id);
        _tryExit(true);
    }

    function _onExited(bytes32 id, bytes calldata data) private {
        (, uint256 sharesLeft) = abi.decode(data, (uint256, uint256));
        if (sharesLeft != 0) return; // partial: retries continue
        fundsOut = true;
        emergency = false;
        lastExitSentAt = 0;
        exitAttempts = 0;
        for (uint256 i; i < _timed.length; ++i) {
            ops[_timed[i]].state = State.Watching;
        }
        emit FundsOut(id);
    }

    function _onDeposited() private {
        fundsOut = false;
        for (uint256 i; i < _timed.length; ++i) {
            bytes32 id = _timed[i];
            emit Armed(id, ops[id].exitAt);
        }
        (bool wanted,) = _exitTarget();
        if (wanted) _tryExit(true);
    }

    function _onDrill(uint256 nonce) private {
        _callback(DRILL_GAS, abi.encodeWithSignature("drillAck(address,uint256)", address(0), nonce));
    }

    // --- internals ---

    function _close(bytes32 id) private returns (bool) {
        Op storage op = ops[id];
        if (op.state != State.Watching && op.state != State.ExitRequested) return false;
        bytes32[] storage list = op.overflow ? _overflow : _timed;
        uint256 slot = op.slot;
        bytes32 last = list[list.length - 1];
        list[slot - 1] = last;
        ops[last].slot = slot;
        list.pop();
        op.state = State.Closed;
        op.slot = 0;
        return true;
    }

    /// @dev Which operation to name in an exit request, if one is wanted now. The vault accepts any
    /// operation the timelock still knows, and an exit moves everything, so one request covers them all.
    function _exitTarget() private view returns (bool, bytes32) {
        if (fundsOut) return (false, 0);
        if (emergency) return (true, emergencyOp);
        if (_overflow.length != 0) return (true, _overflow[_overflow.length - 1]);
        bool found;
        bytes32 best;
        uint256 bestAt = type(uint256).max;
        for (uint256 i; i < _timed.length; ++i) {
            uint256 at = ops[_timed[i]].exitAt;
            if (at <= block.timestamp && at < bestAt) {
                (found, best, bestAt) = (true, _timed[i], at);
            }
        }
        return (found, best);
    }

    /// @dev A newly due operation is requested at once, without waiting for the retry gap.
    function _hasUnrequestedDue() private view returns (bool) {
        for (uint256 i; i < _timed.length; ++i) {
            Op storage op = ops[_timed[i]];
            if (op.state == State.Watching && op.exitAt <= block.timestamp) return true;
        }
        return false;
    }

    function _tryExit(bool force) private {
        if (vault == address(0)) return;
        (bool wanted, bytes32 id) = _exitTarget();
        if (!wanted) return;
        if (!force && lastExitSentAt != 0 && block.timestamp < lastExitSentAt + RETRY_GAP) return;

        lastExitSentAt = block.timestamp;
        uint256 attempt = ++exitAttempts;
        for (uint256 i; i < _timed.length; ++i) {
            Op storage op = ops[_timed[i]];
            if (op.exitAt <= block.timestamp) op.state = State.ExitRequested;
        }
        if (ops[id].overflow && ops[id].state == State.Watching) ops[id].state = State.ExitRequested;
        _callback(EXIT_GAS, abi.encodeWithSignature("exit(address,bytes32)", address(0), id));
        emit ExitSent(id, attempt);
    }

    /// @dev Cron costs money on every tick: none while funds are out or nothing is open, Cron100 while the
    /// next exit is far away, Cron10 when it is near or being retried. Unsubscribe arguments must match
    /// the subscribe call exactly, or it silently does nothing.
    function _syncCron() private {
        uint256 wanted;
        if (vault != address(0) && !fundsOut) {
            if (emergency || _overflow.length != 0) {
                wanted = CRON10;
            } else if (_timed.length != 0) {
                wanted = CRON100;
                for (uint256 i; i < _timed.length; ++i) {
                    if (ops[_timed[i]].exitAt <= block.timestamp + nearWindow) {
                        wanted = CRON10;
                        break;
                    }
                }
            }
        }
        uint256 current = cronTopic;
        if (wanted == current) return;
        cronTopic = wanted;
        if (current != 0) {
            SYSTEM.unsubscribe(block.chainid, CRON, current, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        }
        if (wanted != 0) {
            SYSTEM.subscribe(block.chainid, CRON, wanted, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
        }
        emit CronChanged(wanted);
    }

    function _watch(address source, uint256 topic0) private {
        SYSTEM.subscribe(originChainId, source, topic0, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
    }

    function _callback(uint64 gasLimit, bytes memory payload) private {
        SYSTEM.requestCallbackV_1_0(
            ISystemContract.CallbackConfiguration_V_1_0({
                chainId: originChainId, recipient: vault, gasLimit: gasLimit, payload: payload
            })
        );
    }
}
