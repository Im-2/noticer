// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { AbstractReactive } from "reactive-lib/base/AbstractReactive.sol";
import { ISystemContract } from "reactive-lib/interfaces/ISystemContract.sol";

/// @notice Milestone 0 throwaway. Lasna. Proves:
///  1. a Base Sepolia event reaches react()
///  2. react() can subscribe to Cron10
///  3. a cron tick arrives
///  4. a callback lands on Base Sepolia
///  5. react() can unsubscribe from Cron10 (ticksAfterUnsub must stay 0)
contract M0Reactive is AbstractReactive {
    // Cron emitter and Cron10 topic from dev.reactive.network/subscriptions.
    address internal constant CRON = 0x0000000000000000000000000000000000fffFfF;
    uint256 internal constant CRON10_TOPIC0 = 0x04463f7c1651e6b9774d7f85c85bb94654e3c46ca79b0c16fb16d4183307b687;
    uint256 internal constant PING_TOPIC0 = uint256(keccak256("Ping(uint256,address)"));
    uint64 internal constant CALLBACK_GAS = 500_000; // the proxy keeps most of a 200k limit for itself

    enum Stage { Idle, Armed, Done }

    address public immutable owner;
    uint256 public immutable originChainId;
    address public immutable origin;
    uint256 public immutable cronChainId;

    address public callbackTarget;
    uint256 public destChainId;

    Stage public stage;
    uint256 public pendingN;
    uint256 public pingSeenAt;
    uint256 public ticksWhileArmed;
    uint256 public ticksAfterUnsub;

    event PingSeen(uint256 indexed n, uint256 chainId, uint256 originBlock, uint256 lasnaTime);
    event CronSubscribed(uint256 cronChainId, uint256 lasnaTime);
    event CronTick(uint256 tickBlock, uint256 lasnaTime, uint8 stage);
    event CallbackRequested(uint256 indexed n, address target, uint256 lasnaTime);
    event CronUnsubscribed(uint256 lasnaTime);

    error NotOwner();

    constructor(uint256 originChainId_, address origin_, uint256 cronChainId_) payable {
        owner = msg.sender;
        originChainId = originChainId_;
        origin = origin_;
        cronChainId = cronChainId_ == 0 ? block.chainid : cronChainId_;
        SYSTEM.subscribe(originChainId_, origin_, PING_TOPIC0, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
    }

    function setCallback(uint256 destChainId_, address target_) external {
        if (msg.sender != owner) revert NotOwner();
        destChainId = destChainId_;
        callbackTarget = target_;
    }

    function react(LogRecord calldata log) external onlySystem {
        if (log.contractAddress == origin && log.topic0 == PING_TOPIC0 && log.chainId == originChainId) {
            if (stage == Stage.Armed) return;
            pendingN = log.topic1;
            pingSeenAt = block.timestamp;
            stage = Stage.Armed;
            emit PingSeen(log.topic1, log.chainId, log.blockNumber, block.timestamp);
            SYSTEM.subscribe(cronChainId, CRON, CRON10_TOPIC0, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
            emit CronSubscribed(cronChainId, block.timestamp);
            return;
        }

        if (log.contractAddress == CRON && log.topic0 == CRON10_TOPIC0) {
            emit CronTick(log.blockNumber, block.timestamp, uint8(stage));
            if (stage != Stage.Armed) {
                ticksAfterUnsub++;
                return;
            }
            ticksWhileArmed++;
            bytes memory payload = abi.encodeWithSignature(
                "pong(address,uint256,uint256)", address(0), pendingN, log.blockNumber
            );
            SYSTEM.requestCallbackV_1_0(ISystemContract.CallbackConfiguration_V_1_0({
                chainId: destChainId,
                recipient: callbackTarget,
                gasLimit: CALLBACK_GAS,
                payload: payload
            }));
            emit CallbackRequested(pendingN, callbackTarget, block.timestamp);
            SYSTEM.unsubscribe(cronChainId, CRON, CRON10_TOPIC0, REACTIVE_IGNORE, REACTIVE_IGNORE, REACTIVE_IGNORE);
            stage = Stage.Done;
            emit CronUnsubscribed(block.timestamp);
        }
    }

    /// Lets the owner re-run the loop after a Done round.
    function reset() external {
        if (msg.sender != owner) revert NotOwner();
        stage = Stage.Idle;
    }

    function coverDebt() external {
        _coverDebt();
    }
}
