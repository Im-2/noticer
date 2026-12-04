// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {Base} from "./Base.t.sol";
import {IReactive} from "reactive-lib/interfaces/IReactive.sol";
import {NoticerReactive} from "../src/NoticerReactive.sol";
import {NoticerVault} from "../src/NoticerVault.sol";
import {DemoProtocolVault} from "../src/DemoProtocolVault.sol";

/// @notice One test per row of the spec's edge-case table.
contract GuardTest is Base {
    function test_harmlessCall_noCronNoCallback() public {
        (bytes32 id,) = _schedule(_fee(100), DELAY);
        assertEq(uint256(_state(id)), uint256(NoticerReactive.State.None));
        _assertCronOff();
        assertEq(system.count(), 0);
    }

    function test_feeAboveCeiling_isDangerous() public {
        (bytes32 id,) = _schedule(_fee(101), DELAY);
        assertEq(uint256(_state(id)), uint256(NoticerReactive.State.Watching));
    }

    function test_unknownSelectorOrEmptyData_isDangerous() public view {
        address p = address(protocol);
        assertTrue(guard.isDangerous(p, 0, abi.encodeWithSelector(bytes4(0xdeadbeef))));
        assertTrue(guard.isDangerous(p, 0, ""));
        assertTrue(guard.isDangerous(p, 0, hex"aabb"));
        assertTrue(guard.isDangerous(address(0xBEEF), 0, _fee(1)), "listed selector, other target");
        assertTrue(guard.isDangerous(p, 1, _fee(1)), "value attached");
        assertTrue(guard.isDangerous(p, 0, abi.encodePacked(DemoProtocolVault.setFee.selector)), "no argument");
        assertFalse(guard.isDangerous(p, 0, _fee(100)));
    }

    function test_dangerousChange_exitsOnlyFromExitAt() public {
        (bytes32 id,) = _schedule(_danger(), DELAY);
        assertEq(_exitAt(id), block.timestamp + DELAY - MARGIN);
        assertTrue(_cronOn(guard.CRON10()));

        _tickAfter(DELAY - MARGIN - 1);
        assertEq(system.count(), 0, "no exit before exitAt");

        _tickAfter(1);
        assertEq(system.count(), 1, "one exit at exitAt");
        assertEq(uint256(_state(id)), uint256(NoticerReactive.State.ExitRequested));

        assertTrue(_deliver());
        assertEq(_shares(), 0);
        assertEq(token.balanceOf(owner), 10 * STAKE);
        assertTrue(guard.fundsOut());
        _assertCronOff();
        assertEq(uint256(_state(id)), uint256(NoticerReactive.State.Watching), "still open");

        _tickAfter(60);
        assertEq(system.count(), 1, "no further exits");
    }

    function test_delayShorterThanMargin_immediateExit() public {
        _schedule(_danger(), MARGIN);
        assertEq(system.count(), 1);
        assertTrue(_deliver());
        assertEq(_shares(), 0);
        _assertCronOff();
    }

    function test_cancelledBeforeExitAt_standsDown() public {
        (bytes32 id,) = _schedule(_danger(), DELAY);
        _cancel(id);
        assertEq(uint256(_state(id)), uint256(NoticerReactive.State.Closed));
        _assertCronOff();
        skip(DELAY);
        assertEq(system.count(), 0);
        assertGt(_shares(), 0);
    }

    function test_twoPendingOneCancelled_otherStaysArmed() public {
        (bytes32 a,) = _schedule(_danger(), DELAY);
        (bytes32 b,) = _schedule(_danger(), DELAY + 100);
        _cancel(a);
        assertEq(uint256(_state(b)), uint256(NoticerReactive.State.Watching));
        assertTrue(_cronOn(guard.CRON100()) || _cronOn(guard.CRON10()));
        _tickAfter(DELAY + 100 - MARGIN);
        assertEq(system.count(), 1);
        assertTrue(_deliver());
        assertEq(_shares(), 0);
    }

    function test_batch_harmlessThenDangerous_marksWholeOperation() public {
        bytes32 id = _batch(_fee(1), _danger());
        assertEq(uint256(_state(id)), uint256(NoticerReactive.State.Watching));
        assertEq(guard.timedOps().length, 1);
    }

    function test_batch_dangerousThenHarmless_notDowngradedOrArmedTwice() public {
        bytes32 id = _batch(_danger(), _fee(1));
        assertEq(uint256(_state(id)), uint256(NoticerReactive.State.Watching));
        assertEq(guard.timedOps().length, 1);
    }

    function test_partialLiquidity_redeemsAndRetries() public {
        protocol.lend(600e18);
        _schedule(_danger(), DELAY);
        _tickAfter(DELAY - MARGIN);
        assertTrue(_deliver());
        assertEq(token.balanceOf(owner), 9 * STAKE + 400e18);
        assertGt(_shares(), 0);
        assertFalse(guard.fundsOut());

        _tickAfter(29);
        assertEq(_pending(), 0, "minimum gap");
        _tickAfter(1);
        assertEq(_pending(), 1);
        assertTrue(_deliver());

        token.approve(address(protocol), 600e18);
        protocol.repay(600e18);
        _tickAfter(30);
        assertTrue(_deliver());
        assertEq(_shares(), 0);
        assertEq(token.balanceOf(owner), 10 * STAKE);
        _assertCronOff();
    }

    function test_zeroLiquidity_noRevertAndRetries() public {
        protocol.lend(STAKE);
        _schedule(_danger(), DELAY);
        _tickAfter(DELAY - MARGIN);
        assertTrue(_deliver(), "must not revert");
        assertGt(_shares(), 0);
        _tickAfter(30);
        assertEq(_pending(), 1);
    }

    function test_callbackLost_requestedAgainUntilExited() public {
        _schedule(_danger(), DELAY);
        _tickAfter(DELAY - MARGIN);
        for (uint256 i; i < 5; ++i) {
            _lose();
            _tickAfter(30);
            assertEq(_pending(), 1);
        }
        assertEq(guard.exitAttempts(), 6);
        assertTrue(_deliver());
        _assertCronOff();
    }

    function test_executedBeforeExitSucceeded_immediateExitAndRetries() public {
        (bytes32 id, bytes32 salt) = _schedule(_danger(), DELAY);
        skip(DELAY);
        timelock.execute(address(protocol), 0, _danger(), 0, salt);
        _relay();
        assertEq(uint256(_state(id)), uint256(NoticerReactive.State.Closed));
        assertTrue(guard.emergency());
        assertEq(_pending(), 1);
        _lose();
        _tickAfter(30);
        assertEq(_pending(), 1);
        assertTrue(_deliver(), "vault accepts an executed operation");
        assertEq(_shares(), 0);
        assertFalse(guard.emergency());
        _assertCronOff();
    }

    function test_executedAfterFundsOut_justCloses() public {
        (bytes32 id, bytes32 salt) = _schedule(_danger(), DELAY);
        _tickAfter(DELAY - MARGIN);
        _deliver();
        skip(MARGIN);
        timelock.execute(address(protocol), 0, _danger(), 0, salt);
        _relay();
        assertEq(uint256(_state(id)), uint256(NoticerReactive.State.Closed));
        assertEq(_pending(), 0);
        assertFalse(guard.emergency());
    }

    function test_cancelledOperation_rejectedByVault() public {
        (bytes32 id,) = _schedule(_danger(), DELAY);
        _tickAfter(DELAY - MARGIN);
        timelock.cancel(id); // exit is in flight, Lasna has not heard yet
        assertFalse(_deliver());
        assertGt(_shares(), 0);
    }

    function test_wrongProxyOrReactiveAddress_reverts() public {
        (bytes32 id,) = _schedule(_danger(), DELAY);
        vm.expectRevert();
        vault.exit(address(guard), id);
        vm.expectRevert();
        vault.drillAck(address(guard), 1);
        vm.startPrank(address(proxy));
        vm.expectRevert();
        vault.exit(address(0xBAD), id);
        vm.expectRevert();
        vault.drillAck(address(0xBAD), 1);
        vm.stopPrank();
    }

    function test_directCallToReact_reverts() public {
        vm.expectRevert();
        guard.react(_emptyLog());
    }

    // --- rule 4: deposit after a full exit ---

    function test_depositAfterExit_beforeExitAt_rearmsAndExitsAtExitAt() public {
        // A short operation forces the full exit; once cancelled, only the not-yet-due one remains.
        (bytes32 slow,) = _schedule(_danger(), 1000);
        (bytes32 quick,) = _schedule(_danger(), MARGIN);
        _deliver();
        _cancel(quick);
        assertTrue(guard.fundsOut());
        _deposit(STAKE);
        assertEq(_pending(), 0, "not due yet");
        assertTrue(_cronOn(guard.CRON100()));
        vm.warp(_exitAt(slow) - 1);
        _tick();
        assertEq(_pending(), 0);
        _tickAfter(1);
        assertEq(_pending(), 1);
        assertTrue(_deliver());
        assertEq(_shares(), 0);
    }

    function test_depositAfterExit_afterExitAt_immediateExit() public {
        (bytes32 id,) = _schedule(_danger(), DELAY);
        _tickAfter(DELAY - MARGIN);
        _deliver();
        skip(5); // inside the retry gap on purpose
        _deposit(STAKE);
        assertEq(_pending(), 1);
        assertEq(uint256(_state(id)), uint256(NoticerReactive.State.ExitRequested));
        assertTrue(_cronOn(guard.CRON10()));
        assertTrue(_deliver());
        assertEq(_shares(), 0);
        _assertCronOff();
    }

    // --- bounds and re-use ---

    function test_ninthDangerousOperation_immediateExit() public {
        for (uint256 i; i < 8; ++i) {
            _schedule(_danger(), 10_000);
        }
        assertEq(system.count(), 0);
        (bytes32 ninth,) = _schedule(_danger(), 10_000);
        assertEq(system.count(), 1);
        assertTrue(_deliver());
        assertEq(_shares(), 0);
        _assertCronOff();

        _deposit(STAKE);
        assertEq(_pending(), 1, "still open, so still due");
        _lose();
        _cancel(ninth);
        assertEq(guard.overflowOps().length, 0);
        assertTrue(_cronOn(guard.CRON100()));
    }

    function test_manyOverflowOperations_closeCleanly() public {
        bytes32[] memory ids = new bytes32[](12);
        for (uint256 i; i < 12; ++i) {
            (ids[i],) = _schedule(_danger(), 10_000);
        }
        for (uint256 i; i < 12; ++i) {
            _cancel(ids[i]);
        }
        assertEq(guard.timedOps().length, 0);
        assertEq(guard.overflowOps().length, 0);
        _assertCronOff();
    }

    function test_cancelledIdScheduledAgain_isArmedAgain() public {
        (bytes32 id, bytes32 salt) = _schedule(_danger(), DELAY);
        _cancel(id);
        _scheduleWith(_danger(), DELAY, salt);
        assertEq(uint256(_state(id)), uint256(NoticerReactive.State.Watching));
    }

    // --- cron choice ---

    function test_longDelay_cron100ThenCron10NearExitAt() public {
        (bytes32 id,) = _schedule(_danger(), 3600);
        assertTrue(_cronOn(guard.CRON100()));
        assertFalse(_cronOn(guard.CRON10()));

        vm.warp(_exitAt(id) - 151);
        _tick();
        assertEq(guard.cronTopic(), guard.CRON100());
        _tickAfter(1);
        assertTrue(_cronOn(guard.CRON10()));
        assertFalse(_cronOn(guard.CRON100()), "old subscription removed");
    }

    function test_nearWindowShorterThanCron100_rejected() public {
        vm.expectRevert(abi.encodeWithSelector(NoticerReactive.NearWindowTooShort.selector, 149));
        new NoticerReactive(ORIGIN, address(timelock), MARGIN, 149, new NoticerReactive.Rule[](0));
    }

    // --- drill ---

    function test_drill_passes() public {
        _drill();
        assertEq(uint256(vault.drillStatus(1)), uint256(NoticerVault.DrillStatus.Pending));
        assertTrue(_deliver());
        assertEq(uint256(vault.drillStatus(1)), uint256(NoticerVault.DrillStatus.Passed));
        assertEq(vault.lastDrillPassedAt(), block.timestamp);
        _assertCronOff();
    }

    function test_drillWithoutAck_showsFailed_evenIfAckArrivesLate() public {
        _drill();
        skip(5 minutes + 1);
        assertEq(uint256(vault.drillStatus(1)), uint256(NoticerVault.DrillStatus.Failed));
        assertTrue(_deliver());
        assertEq(uint256(vault.drillStatus(1)), uint256(NoticerVault.DrillStatus.Failed));
        assertEq(vault.lastDrillPassedAt(), 0);
        assertEq(uint256(vault.drillStatus(99)), uint256(NoticerVault.DrillStatus.None));
    }

    // --- owner and deploy guards ---

    function test_ownerWithdraw_worksWithoutReactive() public {
        protocol.lend(600e18);
        vm.prank(owner);
        vault.withdraw();
        assertEq(token.balanceOf(owner), 9 * STAKE + 400e18);
        token.approve(address(protocol), 600e18);
        protocol.repay(600e18);
        vm.prank(owner);
        vault.withdraw();
        assertEq(token.balanceOf(owner), 10 * STAKE);
    }

    function test_onlyOwnerActions() public {
        vm.expectRevert(NoticerVault.NotOwner.selector);
        vault.deposit(1);
        vm.expectRevert(NoticerVault.NotOwner.selector);
        vault.withdraw();
        vm.expectRevert(NoticerVault.NotOwner.selector);
        vault.drill();
        vm.expectRevert(NoticerReactive.VaultAlreadySet.selector);
        guard.setVault(address(1));
        vm.prank(owner);
        vm.expectRevert(NoticerReactive.NotOwner.selector);
        guard.setVault(address(1));
    }

    function test_demoProtocol_changesOnlyThroughTimelock() public {
        vm.expectRevert();
        protocol.setFee(1);
        vm.prank(owner);
        vm.expectRevert(DemoProtocolVault.NotDeployer.selector);
        protocol.lend(1);
    }

    /// @dev Local gas only: the real system contract costs differ. Reactive transactions cap at 900,000.
    function test_worstCaseTick_underReactiveGasCap() public {
        for (uint256 i; i < 8; ++i) {
            _schedule(_danger(), DELAY);
        }
        skip(DELAY - MARGIN);
        uint256 before = gasleft();
        _tick();
        assertLt(before - gasleft(), 600_000);
    }

    // --- helpers ---

    function _drill() private {
        vm.prank(owner);
        vault.drill();
        _relay();
    }

    function _batch(bytes memory first, bytes memory second) private returns (bytes32 id) {
        address[] memory targets = new address[](2);
        targets[0] = targets[1] = address(protocol);
        bytes[] memory data = new bytes[](2);
        (data[0], data[1]) = (first, second);
        uint256[] memory values = new uint256[](2);
        id = timelock.hashOperationBatch(targets, values, data, 0, 0);
        timelock.scheduleBatch(targets, values, data, 0, 0, DELAY);
        _relay();
    }

    function _emptyLog() private pure returns (IReactive.LogRecord memory log) {}
}
