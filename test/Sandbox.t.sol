// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {Base} from "./Base.t.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {IPayable} from "reactive-lib/interfaces/IPayable.sol";
import {DemoProtocolVault, DemoToken} from "../src/DemoProtocolVault.sol";
import {DemoSandbox} from "../src/DemoSandbox.sol";
import {NoticerVault} from "../src/NoticerVault.sol";
import {NoticerReactive} from "../src/NoticerReactive.sol";
import {MockSystem, MockProxy} from "./mocks/Mocks.sol";

contract SandboxTest is Base {
    DemoSandbox internal sandbox;
    address internal visitor = makeAddr("visitor");

    function setUp() public override {
        vm.warp(1_000_000);
        vm.etch(SYSTEM, address(new MockSystem()).code);
        proxy = new MockProxy();
        sandbox = new DemoSandbox();
        token = new DemoToken();
        address[] memory proposers = new address[](1);
        proposers[0] = address(sandbox);
        timelock = new TimelockController(60, proposers, new address[](0), address(0));
        protocol = new DemoProtocolVault(token, address(timelock));
        NoticerReactive.Rule[] memory rules = new NoticerReactive.Rule[](1);
        rules[0] = NoticerReactive.Rule(address(protocol), DemoProtocolVault.setFee.selector, true, 100);
        guard = new NoticerReactive(ORIGIN, address(timelock), MARGIN, 150, rules);
        vault = new NoticerVault(
            IPayable(payable(address(proxy))), address(guard), address(sandbox), timelock, protocol
        );
        guard.setVault(address(vault));
        sandbox.init(vault);
        vm.recordLogs();
    }

    function _start(bool dangerous) internal returns (bytes32 op) {
        vm.prank(visitor);
        op = dangerous ? sandbox.startDangerous() : sandbox.startHarmless();
        _relay();
    }

    function _exit() internal {
        _tickAfter(DELAY - MARGIN);
        assertTrue(_deliver());
        assertEq(_shares(), 0);
        assertTrue(guard.fundsOut());
        _assertCronOff();
    }

    function test_sandboxIsTheOnlyProposerAndCanceller() public {
        assertTrue(timelock.hasRole(timelock.PROPOSER_ROLE(), address(sandbox)));
        assertTrue(timelock.hasRole(timelock.CANCELLER_ROLE(), address(sandbox)));
        assertFalse(timelock.hasRole(timelock.PROPOSER_ROLE(), address(this)));
        assertFalse(timelock.hasRole(timelock.EXECUTOR_ROLE(), address(sandbox)));
        assertFalse(timelock.hasRole(timelock.DEFAULT_ADMIN_ROLE(), address(sandbox)));
        assertEq(vault.owner(), address(sandbox));
        vm.expectPartialRevert(IAccessControl.AccessControlUnauthorizedAccount.selector);
        vm.prank(visitor);
        timelock.schedule(address(protocol), 0, _danger(), 0, 0, DELAY);
        vm.expectRevert(NoticerVault.NotOwner.selector);
        vm.prank(visitor);
        vault.withdraw();
    }

    function test_initOnlyOnceByDeployer() public {
        vm.expectRevert(DemoSandbox.NotDeployer.selector);
        vm.prank(visitor);
        sandbox.init(vault);
        vm.expectRevert(DemoSandbox.AlreadySet.selector);
        sandbox.init(vault);
    }

    function test_harmlessRun_fundsStay() public {
        bytes32 op = _start(false);
        assertTrue(timelock.isOperationPending(op));
        assertEq(_shares(), sandbox.STAKE());
        skip(DELAY);
        _tick();
        assertEq(system.count(), 0);
        _assertCronOff();
    }

    function test_dangerousRun_exitsThenRefillsForTheNextVisitor() public {
        bytes32 first = _start(true);
        _exit();
        assertEq(token.balanceOf(address(sandbox)), sandbox.STAKE(), "funds went to the vault owner");

        skip(sandbox.COOLDOWN());
        bytes32 second = _start(true);
        assertFalse(timelock.isOperation(first), "old change cancelled");
        assertEq(_shares(), sandbox.STAKE(), "refilled");
        assertFalse(guard.fundsOut(), "re-armed");
        assertEq(system.count(), 1, "refill is not exited at once");
        assertEq(uint256(_state(second)), uint256(NoticerReactive.State.Watching));
        _exit();
        assertEq(token.totalSupply(), sandbox.STAKE(), "no tokens minted on a refill");
    }

    function test_harmlessAfterExit_refillStays() public {
        _start(true);
        _exit();
        skip(sandbox.COOLDOWN());
        _start(false);
        skip(DELAY);
        _tick();
        assertEq(_shares(), sandbox.STAKE());
        assertEq(system.count(), 1);
    }

    function test_cooldownAllowsOneRunAtATime() public {
        _start(true);
        uint256 ready = block.timestamp + sandbox.COOLDOWN();
        vm.expectRevert(abi.encodeWithSelector(DemoSandbox.CoolingDown.selector, ready));
        sandbox.startHarmless();
        vm.warp(ready - 1);
        vm.expectRevert(abi.encodeWithSelector(DemoSandbox.CoolingDown.selector, ready));
        sandbox.startDangerous();
        vm.warp(ready);
        sandbox.startHarmless();
    }

    function test_anyoneCanCancel_guardStandsDown() public {
        bytes32 op = _start(true);
        vm.prank(makeAddr("someone else"));
        sandbox.cancel();
        _relay();
        assertEq(uint256(_state(op)), uint256(NoticerReactive.State.Closed));
        _assertCronOff();
        assertEq(_shares(), sandbox.STAKE());
        vm.expectRevert(DemoSandbox.NothingToCancel.selector);
        sandbox.cancel();
        // cancelling does not reset the cooldown
        vm.expectPartialRevert(DemoSandbox.CoolingDown.selector);
        sandbox.startDangerous();
    }

    function test_nothingToCancelBeforeFirstRun() public {
        vm.expectRevert(DemoSandbox.NothingToCancel.selector);
        sandbox.cancel();
    }

    function test_strayDonatedSharesDoNotBlockTheNextRun() public {
        _start(true);
        _exit();
        token.mint(address(this), 5e18);
        token.approve(address(protocol), 5e18);
        protocol.deposit(5e18, address(vault)); // shares sent straight to the vault: no Deposited event
        skip(sandbox.COOLDOWN());
        _start(true);
        assertFalse(guard.fundsOut());
        _exit();
    }
}
