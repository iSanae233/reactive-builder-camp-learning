// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

interface ITestVaultHold {
    function vaultLocked() external view returns (bool);
}

/// @notice Isolated Lasna test vault. Execution funding remains in the observer.
/// @dev Only the owner may deposit or manually withdraw. The observer never transfers
/// assets or accesses a monitored wallet. A High observation temporarily blocks withdrawals.
contract GuardedTestVault {
    address public immutable owner;
    ITestVaultHold public immutable observer;

    event Deposited(uint256 amount);
    event Withdrawn(uint256 amount);

    constructor(address owner_, address observer_) {
        require(block.chainid == 5318007 && owner_ != address(0) && observer_ != address(0), "invalid testnet");
        owner = owner_;
        observer = ITestVaultHold(observer_);
    }

    function deposit() external payable {
        require(msg.sender == owner && msg.value > 0, "owner deposit only");
        require(!observer.vaultLocked(), "vault held");
        emit Deposited(msg.value);
    }

    function withdraw(uint256 amount) external {
        require(msg.sender == owner, "owner only");
        require(!observer.vaultLocked(), "vault held");
        require(amount > 0 && amount <= address(this).balance, "invalid amount");
        (bool ok,) = payable(owner).call{value: amount}("");
        require(ok, "withdrawal failed");
        emit Withdrawn(amount);
    }
}
