// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {Test, Vm, console} from "forge-std/Test.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {IPayable} from "reactive-lib/interfaces/IPayable.sol";
import {ISystemContract} from "reactive-lib/interfaces/ISystemContract.sol";
import {DemoProtocolVault, DemoToken} from "../src/DemoProtocolVault.sol";
import {NoticerVault} from "../src/NoticerVault.sol";

/// @notice Measures the callback gas NoticerVault.exit needs through the REAL Base Sepolia callback proxy,
/// on a fork. Nothing is sent to a live network. Skipped unless BASE_FORK_RPC is set:
///   BASE_FORK_RPC=https://sepolia.base.org forge test --match-contract GasForkTest --isolate -vv
contract GasForkTest is Test {
    address constant PROXY = 0x476F44b11F5C942c58f4c8E3d0300E5710743585;
    address constant RELAYER = 0xF9F61C1D3325e2d4aBb55dd9e0Db84F7A0D914B0; // sender of the live M0 callbacks
    address constant REACTIVE = address(0xc0de);
    // Milestone 0 run 1, live: 200,000 gas failed here. Used to check this harness against reality.
    address constant M0_CALLBACK = 0x8d18D1B9cF6cAB1DA59fCfE82D334b6227034b54;
    address constant M0_REACTIVE = 0x4d986d0674830176a9db01728b890F0b14af3AF0;

    DemoToken token;
    DemoProtocolVault protocol;
    NoticerVault vault;
    bytes32 opId;
    bool forked;

    function setUp() public {
        string memory rpc = vm.envOr("BASE_FORK_RPC", string(""));
        if (bytes(rpc).length == 0) return;
        vm.createSelectFork(rpc);
        forked = true;

        token = new DemoToken();
        address[] memory me = new address[](1);
        me[0] = address(this);
        TimelockController timelock = new TimelockController(0, me, me, address(0));
        protocol = new DemoProtocolVault(token, address(timelock));
        vault = new NoticerVault(IPayable(payable(PROXY)), REACTIVE, address(this), timelock, protocol);
        token.mint(address(this), 1000e18);
        token.approve(address(vault), 1000e18);
        vault.deposit(1000e18); // owner's token balance is now 0: the dearest case for the transfer back
        timelock.schedule(address(protocol), 0, hex"1234", 0, 0, 1000);
        opId = timelock.hashOperation(address(protocol), 0, hex"1234", 0, 0);
        (bool ok,) = PROXY.call{value: 0.01 ether}(abi.encodeWithSignature("depositTo(address)", address(vault)));
        require(ok, "depositTo");
    }

    function test_fork_harnessReproducesLiveFailure() public {
        vm.skip(!forked);
        bytes memory payload = abi.encodeWithSignature("pong(address,uint256,uint256)", address(0), 1, 1);
        bytes32 pong = keccak256("Pong(address,uint256,uint256,uint256)");
        assertFalse(_try(M0_CALLBACK, M0_REACTIVE, payload, 200_000, pong), "200k failed live");
        assertTrue(_try(M0_CALLBACK, M0_REACTIVE, payload, 500_000, pong));
    }

    function test_fork_measureExitGas() public {
        vm.skip(!forked);
        uint256 full = _minimum();
        console.log("full exit, minimum callback gas limit:", full);
        protocol.lend(600e18);
        console.log("partial exit, minimum:", _minimum());
        protocol.lend(400e18);
        console.log("zero liquidity, minimum:", _minimum());
        assertLt(full * 3 / 2, 600_000, "EXIT_GAS needs at least 50% headroom");
    }

    function _minimum() private returns (uint256) {
        bytes memory payload = abi.encodeWithSignature("exit(address,bytes32)", address(0), opId);
        bytes32 exited = keccak256("Exited(bytes32,uint256,uint256)");
        uint256 lo = 100_000;
        uint256 hi = 1_500_000;
        assertTrue(_try(address(vault), REACTIVE, payload, hi, exited));
        while (hi - lo > 1000) {
            uint256 mid = (lo + hi) / 2;
            if (_try(address(vault), REACTIVE, payload, mid, exited)) hi = mid;
            else lo = mid;
        }
        return hi;
    }

    /// @dev One delivery as the relayer sends it, then rolled back.
    function _try(address recipient, address reactive, bytes memory payload, uint256 gasLimit, bytes32 expected)
        private
        returns (bool found)
    {
        assembly {
            mstore(add(payload, 36), reactive)
        }
        bytes memory data = abi.encodeWithSelector(
            bytes4(0x8d1f0fa1), // deliverCallback, as in the live proxy transactions
            uint256(0),
            abi.encode(ISystemContract.CallbackConfiguration_V_1_0(84532, recipient, uint64(gasLimit), payload))
        );
        uint256 intrinsic = 21_000;
        for (uint256 i; i < data.length; ++i) {
            intrinsic += data[i] == 0 ? 4 : 16;
        }

        uint256 snapshot = vm.snapshotState();
        vm.cool(PROXY);
        vm.cool(recipient);
        if (recipient == address(vault)) {
            vm.cool(address(protocol));
            vm.cool(address(token));
        }
        vm.recordLogs();
        vm.prank(RELAYER, RELAYER);
        (bool ok,) = PROXY.call{gas: gasLimit - intrinsic}(data);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; ++i) {
            if (ok && logs[i].emitter == recipient && logs[i].topics[0] == expected) found = true;
        }
        vm.revertToState(snapshot);
    }
}
