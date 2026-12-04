// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {Test, Vm} from "forge-std/Test.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {IPayable} from "reactive-lib/interfaces/IPayable.sol";
import {IReactive} from "reactive-lib/interfaces/IReactive.sol";
import {DemoProtocolVault, DemoToken} from "../src/DemoProtocolVault.sol";
import {NoticerVault} from "../src/NoticerVault.sol";
import {NoticerReactive} from "../src/NoticerReactive.sol";
import {MockSystem, MockProxy} from "./mocks/Mocks.sol";

/// @dev Both chains in one EVM. Real TimelockController and vault logs are relayed into react().
abstract contract Base is Test {
    uint256 internal constant ORIGIN = 84532;
    address internal constant SYSTEM = 0x8888888888888888888888888888888888888888;
    uint256 internal constant DELAY = 180;
    uint256 internal constant MARGIN = 60;
    uint256 internal constant STAKE = 1000e18;

    address internal owner = makeAddr("owner");
    MockSystem internal system = MockSystem(SYSTEM);
    MockProxy internal proxy;
    DemoToken internal token;
    TimelockController internal timelock;
    DemoProtocolVault internal protocol;
    NoticerReactive internal guard;
    NoticerVault internal vault;
    uint256 internal delivered;
    uint256 internal saltNonce;

    function setUp() public virtual {
        vm.warp(1_000_000);
        vm.etch(SYSTEM, address(new MockSystem()).code);
        proxy = new MockProxy();
        token = new DemoToken();
        address[] memory me = new address[](1);
        me[0] = address(this);
        timelock = new TimelockController(0, me, me, address(0));
        protocol = new DemoProtocolVault(token, address(timelock));

        NoticerReactive.Rule[] memory rules = new NoticerReactive.Rule[](1);
        rules[0] = NoticerReactive.Rule(address(protocol), DemoProtocolVault.setFee.selector, true, 100);
        guard = new NoticerReactive(ORIGIN, address(timelock), MARGIN, 150, rules);
        vault = new NoticerVault(IPayable(payable(address(proxy))), address(guard), owner, timelock, protocol);
        guard.setVault(address(vault));
        vm.recordLogs();

        token.mint(owner, 10 * STAKE);
        vm.prank(owner);
        token.approve(address(vault), type(uint256).max);
        _deposit(STAKE);
    }

    // --- owner and timelock actions, each followed by the event relay ---

    function _deposit(uint256 amount) internal {
        vm.prank(owner);
        vault.deposit(amount);
        _relay();
    }

    function _fee(uint256 bps) internal pure returns (bytes memory) {
        return abi.encodeCall(DemoProtocolVault.setFee, (bps));
    }

    function _danger() internal view returns (bytes memory) {
        return abi.encodeCall(DemoProtocolVault.setOracle, (address(this)));
    }

    function _schedule(bytes memory data, uint256 delay) internal returns (bytes32 id, bytes32 salt) {
        salt = bytes32(++saltNonce);
        id = _scheduleWith(data, delay, salt);
    }

    function _scheduleWith(bytes memory data, uint256 delay, bytes32 salt) internal returns (bytes32 id) {
        id = timelock.hashOperation(address(protocol), 0, data, 0, salt);
        timelock.schedule(address(protocol), 0, data, 0, salt, delay);
        _relay();
    }

    function _cancel(bytes32 id) internal {
        timelock.cancel(id);
        _relay();
    }

    // --- the network ---

    function _relay() internal {
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].topics.length == 0) continue;
            uint256 t0 = uint256(logs[i].topics[0]);
            if (!system.subscribed(system.key(address(guard), ORIGIN, logs[i].emitter, t0))) continue;
            _react(
                ORIGIN,
                logs[i].emitter,
                t0,
                logs[i].topics.length > 1 ? uint256(logs[i].topics[1]) : 0,
                logs[i].topics.length > 2 ? uint256(logs[i].topics[2]) : 0,
                logs[i].data
            );
        }
    }

    function _react(uint256 chainId, address source, uint256 t0, uint256 t1, uint256 t2, bytes memory data) internal {
        IReactive.LogRecord memory log =
            IReactive.LogRecord(chainId, source, t0, t1, t2, 0, data, block.number, 0, 0, 0, 0);
        vm.prank(SYSTEM);
        guard.react(log);
    }

    function _cronOn(uint256 topic) internal view returns (bool) {
        return system.subscribed(system.key(address(guard), block.chainid, guard.CRON(), topic));
    }

    /// @dev Delivers a cron tick only if the guard is actually subscribed.
    function _tick() internal {
        uint256 topic = guard.cronTopic();
        if (topic != 0 && _cronOn(topic)) _react(block.chainid, guard.CRON(), topic, 0, 0, "");
    }

    function _tickAfter(uint256 secs) internal {
        skip(secs);
        _tick();
    }

    function _pending() internal view returns (uint256) {
        return system.count() - delivered;
    }

    function _deliver() internal returns (bool ok) {
        ok = true;
        while (delivered < system.count()) {
            MockSystem.Callback memory c = system.callbackAt(delivered++);
            assertEq(c.chainId, ORIGIN);
            assertGe(c.gasLimit, 500_000);
            ok = proxy.deliver(c.recipient, c.gasLimit, c.payload, c.sender) && ok;
        }
        _relay();
    }

    function _lose() internal {
        delivered = system.count();
    }

    function _state(bytes32 id) internal view returns (NoticerReactive.State state) {
        (state,,,,) = guard.ops(id);
    }

    function _exitAt(bytes32 id) internal view returns (uint256 at) {
        (,,, at,) = guard.ops(id);
    }

    function _shares() internal view returns (uint256) {
        return protocol.balanceOf(address(vault));
    }

    function _assertCronOff() internal view {
        assertEq(guard.cronTopic(), 0);
        assertFalse(_cronOn(guard.CRON10()));
        assertFalse(_cronOn(guard.CRON100()));
    }
}
