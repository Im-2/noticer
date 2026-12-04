// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

/// @notice Milestone 0 throwaway. Base Sepolia. Emits the event the reactive contract listens for.
contract M0Origin {
    event Ping(uint256 indexed n, address indexed caller);

    uint256 public count;

    function ping() external {
        emit Ping(++count, msg.sender);
    }
}
