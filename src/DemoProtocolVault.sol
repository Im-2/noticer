// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ERC4626} from "@openzeppelin/contracts/token/ERC20/extensions/ERC4626.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

/// @notice DEMO ONLY. A freely mintable token used by the demo protocol.
contract DemoToken is ERC20("Noticer Demo Token", "DEMO") {
    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

/// @notice DEMO PROTOCOL, not a real one. An ERC-4626 vault whose admin changes go through a timelock
/// (the owner), with a `lend` helper that removes liquidity so partial exits can be shown.
contract DemoProtocolVault is ERC4626, Ownable {
    using SafeERC20 for IERC20;

    /// @notice Account allowed to move liquidity out with `lend`.
    address public immutable deployer;
    uint256 public feeBps;
    address public oracle;
    uint256 public totalLent;

    event FeeSet(uint256 feeBps);
    event OracleSet(address oracle);

    error NotDeployer();
    error FeeTooHigh(uint256 feeBps);

    constructor(IERC20 asset_, address timelock_)
        ERC20("Noticer Demo Vault Share", "dvDEMO")
        ERC4626(asset_)
        Ownable(timelock_)
    {
        deployer = msg.sender;
    }

    modifier onlyDeployer() {
        if (msg.sender != deployer) revert NotDeployer();
        _;
    }

    /// @dev The fee is stored but never charged: it only needs to be a change worth noticing.
    function setFee(uint256 feeBps_) external onlyOwner {
        if (feeBps_ > 10_000) revert FeeTooHigh(feeBps_);
        feeBps = feeBps_;
        emit FeeSet(feeBps_);
    }

    function setOracle(address oracle_) external onlyOwner {
        oracle = oracle_;
        emit OracleSet(oracle_);
    }

    function lend(uint256 amount) external onlyDeployer {
        totalLent += amount;
        IERC20(asset()).safeTransfer(deployer, amount);
    }

    function repay(uint256 amount) external onlyDeployer {
        totalLent -= amount;
        IERC20(asset()).safeTransferFrom(deployer, address(this), amount);
    }

    /// @dev Lent assets still belong to depositors, so the share price does not move when lending.
    function totalAssets() public view override returns (uint256) {
        return _cash() + totalLent;
    }

    function maxWithdraw(address owner_) public view override returns (uint256) {
        return Math.min(super.maxWithdraw(owner_), _cash());
    }

    function maxRedeem(address owner_) public view override returns (uint256) {
        return Math.min(super.maxRedeem(owner_), _convertToShares(_cash(), Math.Rounding.Floor));
    }

    function _cash() private view returns (uint256) {
        return IERC20(asset()).balanceOf(address(this));
    }
}
