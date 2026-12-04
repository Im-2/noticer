// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { AbstractCallback } from "reactive-lib/base/AbstractCallback.sol";
import { IPayable } from "reactive-lib/interfaces/IPayable.sol";

/// @notice Milestone 0 throwaway. Base Sepolia. Receives the callback from M0Reactive via the callback proxy.
contract M0Callback is AbstractCallback {
    event Pong(address indexed reactiveSender, uint256 indexed n, uint256 lasnaTick, uint256 receivedAt);

    uint256 public lastN;
    uint256 public lastReceivedAt;

    constructor(IPayable callbackProxy_, address reactive_) AbstractCallback(callbackProxy_, reactive_) {}

    /// First argument is the placeholder the proxy overwrites with the reactive contract's address.
    function pong(address sender, uint256 n, uint256 lasnaTick)
        external
        onlyServiceProvider
        onlyCallbackSender(sender)
    {
        lastN = n;
        lastReceivedAt = block.timestamp;
        emit Pong(sender, n, lasnaTick, block.timestamp);
    }

    function coverDebt() external {
        _coverDebt();
    }
}
