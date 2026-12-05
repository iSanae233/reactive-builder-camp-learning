// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {ISystemContract} from "@reactive/src/interfaces/ISystemContract.sol";

interface VmGuardian {
    function etch(address who, bytes calldata code) external;
    function prank(address who) external;
    function expectRevert() external;
    function expectEmit(bool checkTopic1, bool checkTopic2, bool checkTopic3, bool checkData, address emitter) external;
}

contract SystemMock {
    bytes32 public filter;
    uint256 public unsubscriptions;
    uint256 public requests;
    uint64 public requestedGas;
    bytes public payload;

    function subscribe(uint256 c, address a, uint256 t0, uint256 t1, uint256 t2, uint256 t3) external {
        require(filter == 0, "already subscribed");
        filter = keccak256(abi.encode(c, a, t0, t1, t2, t3));
    }

    function unsubscribe(uint256 c, address a, uint256 t0, uint256 t1, uint256 t2, uint256 t3) external {
        require(filter == keccak256(abi.encode(c, a, t0, t1, t2, t3)), "wrong filter");
        filter = 0;
        unsubscriptions++;
    }

    function requestCallbackV_1_0(ISystemContract.CallbackConfiguration_V_1_0 calldata config) external {
        require(config.chainId == 11155111 && config.recipient != address(0));
        requests++;
        requestedGas = config.gasLimit;
        payload = config.payload;
    }
}

contract TokenMock {
    mapping(address => uint256) public balanceOf;
    bool public refuse;

    function mint(address a, uint256 v) external {
        balanceOf[a] += v;
    }

    function setRefuse(bool value) external {
        refuse = value;
    }

    function transfer(address to, uint256 v) external returns (bool) {
        require(balanceOf[msg.sender] >= v);
        balanceOf[msg.sender] -= v;
        balanceOf[to] += v;
        return !refuse;
    }
}
