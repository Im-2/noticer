// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {DemoProtocolVault, DemoToken} from "./DemoProtocolVault.sol";
import {NoticerVault} from "./NoticerVault.sol";

/// @notice DEMO ONLY. Lets any wallet try the guard on a throwaway deployment. This contract owns a
/// NoticerVault and is the only proposer and canceller of a timelock that governs the demo protocol.
/// It can schedule one fixed harmless change or one fixed dangerous change, and cancel it. Nothing else.
/// It holds only freely mintable demo tokens.
contract DemoSandbox {
    uint256 public constant COOLDOWN = 5 minutes;
    uint256 public constant DELAY = 180;
    uint256 public constant STAKE = 1000e18;
    uint256 public constant HARMLESS_FEE = 50;

    address private immutable deployer;

    TimelockController public timelock;
    NoticerVault public vault;
    DemoProtocolVault public protocol;
    DemoToken public token;

    bytes32 public currentOp;
    uint256 public lastStart;
    uint256 public runCount;

    event RunStarted(uint256 indexed run, address indexed visitor, bytes32 opId, bool dangerous);
    event RunCancelled(uint256 indexed run, address indexed visitor, bytes32 opId);

    error NotDeployer();
    error AlreadySet();
    error NotReady();
    error CoolingDown(uint256 readyAt);
    error NothingToCancel();

    constructor() {
        deployer = msg.sender;
    }

    /// @notice One-time wiring: the vault and timelock need this contract's address before they exist.
    function init(NoticerVault vault_) external {
        if (msg.sender != deployer) revert NotDeployer();
        if (address(vault) != address(0)) revert AlreadySet();
        vault = vault_;
        timelock = vault_.timelock();
        protocol = DemoProtocolVault(address(vault_.protocolVault()));
        token = DemoToken(address(vault_.asset()));
        token.approve(address(vault_), type(uint256).max);
    }

    function startHarmless() external returns (bytes32) {
        return _start(false);
    }

    function startDangerous() external returns (bytes32) {
        return _start(true);
    }

    /// @notice Cancels the current run's change, if it is still pending.
    function cancel() external {
        bytes32 op = currentOp;
        if (op == bytes32(0) || !timelock.isOperationPending(op)) revert NothingToCancel();
        timelock.cancel(op);
        emit RunCancelled(runCount, msg.sender, op);
    }

    function readyAt() public view returns (uint256) {
        return lastStart == 0 ? 0 : lastStart + COOLDOWN;
    }

    /// @dev Order matters to the guard: close the old operation, then deposit (which re-arms it after an
    /// exit), then announce the new change.
    function _start(bool dangerous) private returns (bytes32 op) {
        if (address(vault) == address(0)) revert NotReady();
        if (block.timestamp < readyAt()) revert CoolingDown(readyAt());
        lastStart = block.timestamp;
        uint256 run = ++runCount;

        if (currentOp != bytes32(0) && timelock.isOperationPending(currentOp)) timelock.cancel(currentOp);

        // Take everything back and deposit a fresh stake, so every run starts the same way.
        vault.withdraw();
        uint256 held = token.balanceOf(address(this));
        if (held < STAKE) token.mint(address(this), STAKE - held);
        vault.deposit(STAKE);

        bytes memory data = dangerous
            ? abi.encodeCall(DemoProtocolVault.setOracle, (address(this)))
            : abi.encodeCall(DemoProtocolVault.setFee, (HARMLESS_FEE));
        bytes32 salt = bytes32(run);
        op = timelock.hashOperation(address(protocol), 0, data, bytes32(0), salt);
        currentOp = op;
        timelock.schedule(address(protocol), 0, data, bytes32(0), salt, DELAY);
        emit RunStarted(run, msg.sender, op, dangerous);
    }
}
