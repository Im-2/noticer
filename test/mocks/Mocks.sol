// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {ISystemContract} from "reactive-lib/interfaces/ISystemContract.sol";

/// @dev Stands in for the system contract at 0x8888...8888 (installed with vm.etch).
contract MockSystem {
    struct Callback {
        uint256 chainId;
        address recipient;
        uint64 gasLimit;
        bytes payload;
        address sender;
    }

    mapping(bytes32 => bool) public subscribed;
    Callback[] internal _callbacks;

    function key(address who, uint256 chainId, address source, uint256 t0) public pure returns (bytes32) {
        return keccak256(abi.encode(who, chainId, source, t0));
    }

    function subscribe(uint256 c, address s, uint256 t0, uint256, uint256, uint256) external {
        subscribed[key(msg.sender, c, s, t0)] = true;
    }

    function unsubscribe(uint256 c, address s, uint256 t0, uint256, uint256, uint256) external {
        subscribed[key(msg.sender, c, s, t0)] = false;
    }

    function requestCallbackV_1_0(ISystemContract.CallbackConfiguration_V_1_0 memory cfg) external {
        _callbacks.push(Callback(cfg.chainId, cfg.recipient, cfg.gasLimit, cfg.payload, msg.sender));
    }

    function count() external view returns (uint256) {
        return _callbacks.length;
    }

    function callbackAt(uint256 i) external view returns (Callback memory) {
        return _callbacks[i];
    }

    function debt(address) external pure returns (uint256) {
        return 0;
    }
}

/// @dev Stands in for the destination callback proxy: writes the reactive address over the first argument.
contract MockProxy {
    function deliver(address recipient, uint64 gasLimit, bytes memory payload, address reactive)
        external
        returns (bool ok)
    {
        assembly {
            mstore(add(payload, 36), reactive)
        }
        (ok,) = recipient.call{gas: gasLimit}(payload);
    }

    function debt(address) external pure returns (uint256) {
        return 0;
    }
}
