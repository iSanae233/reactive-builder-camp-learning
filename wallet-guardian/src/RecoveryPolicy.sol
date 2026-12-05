// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

/// @notice Immutable, single-asset recovery policy shared by the two testnet contracts.
library RecoveryPolicy {
    uint256 internal constant SOURCE_CHAIN = 11155111;
    uint256 internal constant TRANSFER_TOPIC = uint256(keccak256("Transfer(address,address,uint256)"));
    uint256 internal constant APPROVAL_TOPIC = uint256(keccak256("Approval(address,address,uint256)"));

    struct Config {
        address token;
        address watched;
        address coldWallet;
        uint256 transferLimit;
        uint256 approvalLimit;
        uint256 maxRecovery;
        uint256 expiresAt;
        bool strictSpender;
        address[] knownRecipients;
        address[] trustedSpenders;
    }

    function validate(Config memory c) internal view {
        require(c.token != address(0) && c.watched != address(0), "zero asset/wallet");
        require(
            c.coldWallet != address(0) && c.coldWallet != c.watched && c.coldWallet != c.token, "invalid cold wallet"
        );
        require(c.maxRecovery > 0 && c.maxRecovery < type(uint256).max, "finite recovery cap required");
        require(c.expiresAt > block.timestamp && c.expiresAt <= block.timestamp + 30 days, "expiry out of range");
        _validateList(c.knownRecipients);
        _validateList(c.trustedSpenders);
    }

    function _validateList(address[] memory accounts) private pure {
        require(accounts.length <= 32, "list too large");
        for (uint256 i; i < accounts.length; ++i) {
            require(accounts[i] != address(0), "zero list entry");
            for (uint256 j; j < i; ++j) {
                require(accounts[i] != accounts[j], "duplicate list entry");
            }
        }
    }

    function isRisk(Config storage c, address guardian, uint256 topic, address counterparty, uint256 amount)
        internal
        view
        returns (bool)
    {
        if (amount == 0) return false;
        if (topic == TRANSFER_TOPIC) {
            if (counterparty == c.watched || counterparty == c.coldWallet) return false;
            for (uint256 i; i < c.knownRecipients.length; ++i) {
                if (counterparty == c.knownRecipients[i]) return false;
            }
            return amount > c.transferLimit;
        }
        if (topic != APPROVAL_TOPIC || counterparty == guardian) return false;
        if (amount == type(uint256).max || amount > c.approvalLimit) return true;
        if (!c.strictSpender) return false;
        for (uint256 i; i < c.trustedSpenders.length; ++i) {
            if (counterparty == c.trustedSpenders[i]) return false;
        }
        return true;
    }

    function eventId(bytes32 policyHash, uint256 txHash, uint256 logIndex) internal pure returns (bytes32) {
        return keccak256(abi.encode(SOURCE_CHAIN, policyHash, txHash, logIndex));
    }
}
