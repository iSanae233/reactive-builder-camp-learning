// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {ISystemContract} from "@reactive/src/interfaces/ISystemContract.sol";

interface VmGas {
    function prank(address sender) external;
}

interface ITokenGas {
    function balanceOf(address who) external view returns (uint256);
}

// Run explicitly against Sepolia block 12256831; excluded from default test glob.
contract GasRegression {
    VmGas constant vm = VmGas(address(uint160(uint256(keccak256("hevm cheat code")))));
    address constant PROXY = 0xAa14d9Cd0f788Ca23d11805986C1d8bd035D23b4;
    address constant VAULT = 0x3A19D1bF53038f0076E6bbdfeb0B04d5e9A4b3B4;
    address constant REACTIVE = 0xf24F9BA51bcceA6d3734C846d4DDBf62798750DF;
    address constant SAFE = 0xd80F0034F24e714fe24498dEF21E93af5127d4B0;
    ITokenGas constant TOKEN = ITokenGas(0x4D770C64d73Fc6c9D2B3615B7bDc6E3D03e28759);

    function testForkProxyLargerBudgetProtects() public {
        bytes memory p = abi.encodeWithSignature(
            "protect(address,uint256,uint256,uint256,address,uint256)",
            REACTIVE,
            uint256(11155111),
            uint256(0x4af5098d0a1e6b1b2c0797742ed91eb9c7c090d12a9d5320a7465bf60c651285),
            uint256(169),
            address(0xdead),
            uint256(1 ether)
        );
        uint256 beforeBalance = TOKEN.balanceOf(SAFE);
        bytes memory config = abi.encode(ISystemContract.CallbackConfiguration_V_1_0({
            chainId: 11155111, recipient: VAULT, gasLimit: 2_000_000, payload: p
        }));
        vm.prank(0xF9F61C1D3325e2d4aBb55dd9e0Db84F7A0D914B0);
        (bool high,) = PROXY.call{gas: 2_000_000}(abi.encodeWithSignature("deliverCallback(uint8,bytes)", uint8(0), config));
        require(high, "larger budget failed");
        require(TOKEN.balanceOf(SAFE) == beforeBalance + 10 ether, "transfer not completed");
    }
}
