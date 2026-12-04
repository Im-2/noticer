// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC4626} from "@openzeppelin/contracts/interfaces/IERC4626.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {AbstractCallback} from "reactive-lib/base/AbstractCallback.sol";
import {IPayable} from "reactive-lib/interfaces/IPayable.sol";

/// @notice Holds one owner's shares of one ERC-4626 vault, and lets one reactive contract move them out
/// to that owner. Assets can only ever go to the owner.
contract NoticerVault is AbstractCallback {
    using SafeERC20 for IERC20;

    enum DrillStatus {
        None,
        Pending,
        Passed,
        Failed
    }

    /// @notice A drill not acknowledged within this time has failed.
    uint256 public constant DRILL_TIMEOUT = 5 minutes;

    address public immutable owner;
    TimelockController public immutable timelock;
    IERC4626 public immutable protocolVault;
    IERC20 public immutable asset;

    uint256 public drillNonce;
    mapping(uint256 nonce => uint256 time) public drillRequestedAt;
    mapping(uint256 nonce => uint256 time) public drillPassedAt;
    uint256 public lastDrillPassedAt;

    event Deposited(uint256 assets, uint256 shares);
    event Withdrawn(uint256 assets, uint256 sharesLeft);
    event Exited(bytes32 indexed opId, uint256 assets, uint256 sharesLeft);
    event DrillRequested(uint256 indexed nonce);
    event DrillPassed(uint256 indexed nonce);
    event DrillLate(uint256 indexed nonce);

    error NotOwner();
    error UnknownOperation(bytes32 opId);

    constructor(
        IPayable callbackProxy_,
        address reactive_,
        address owner_,
        TimelockController timelock_,
        IERC4626 protocolVault_
    ) AbstractCallback(callbackProxy_, reactive_) {
        owner = owner_;
        timelock = timelock_;
        protocolVault = protocolVault_;
        asset = IERC20(protocolVault_.asset());
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    function deposit(uint256 assets) external onlyOwner {
        asset.safeTransferFrom(owner, address(this), assets);
        asset.forceApprove(address(protocolVault), assets);
        uint256 shares = protocolVault.deposit(assets, address(this));
        emit Deposited(assets, shares);
    }

    /// @notice Owner's way out that needs nothing from Reactive. Redeems as much as liquidity allows.
    function withdraw() external onlyOwner {
        uint256 assets = _redeemAll();
        uint256 loose = asset.balanceOf(address(this));
        if (loose > 0) asset.safeTransfer(owner, loose);
        emit Withdrawn(assets + loose, protocolVault.balanceOf(address(this)));
    }

    /// @notice Callback from the reactive contract. Does not revert for lack of shares or liquidity.
    function exit(address sender, bytes32 opId) external onlyServiceProvider onlyCallbackSender(sender) {
        if (!timelock.isOperation(opId)) revert UnknownOperation(opId);
        uint256 assets = _redeemAll();
        emit Exited(opId, assets, protocolVault.balanceOf(address(this)));
    }

    function drill() external onlyOwner {
        uint256 nonce = ++drillNonce;
        drillRequestedAt[nonce] = block.timestamp;
        emit DrillRequested(nonce);
    }

    function drillAck(address sender, uint256 nonce) external onlyServiceProvider onlyCallbackSender(sender) {
        DrillStatus status = drillStatus(nonce);
        if (status == DrillStatus.Pending) {
            drillPassedAt[nonce] = block.timestamp;
            lastDrillPassedAt = block.timestamp;
            emit DrillPassed(nonce);
        } else if (status == DrillStatus.Failed) {
            emit DrillLate(nonce);
        }
    }

    function drillStatus(uint256 nonce) public view returns (DrillStatus) {
        uint256 requested = drillRequestedAt[nonce];
        if (requested == 0) return DrillStatus.None;
        if (drillPassedAt[nonce] != 0) return DrillStatus.Passed;
        return block.timestamp > requested + DRILL_TIMEOUT ? DrillStatus.Failed : DrillStatus.Pending;
    }

    function coverDebt() external {
        _coverDebt();
    }

    function _redeemAll() private returns (uint256 assets) {
        uint256 shares = Math.min(protocolVault.balanceOf(address(this)), protocolVault.maxRedeem(address(this)));
        if (shares > 0) assets = protocolVault.redeem(shares, owner, address(this));
    }
}
