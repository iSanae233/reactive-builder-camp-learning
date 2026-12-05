// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {AbstractReactive} from "@reactive/src/base/AbstractReactive.sol";

/// @notice V2 read-only risk observer with explicit owner-controlled, revisioned policy updates.
/// @dev Records risk signals only. No token allowance, callback or asset transfer authority.
contract ConfigurableWalletRiskObserver is AbstractReactive {
    enum Kind {
        Transfer,
        Approval
    }

    enum Risk {
        Info,
        Review,
        High
    }

    enum Reason {
        KnownRecipient,
        UnfamiliarRecipient,
        TransferAboveLimit,
        ZeroAllowance,
        ExpectedApproval,
        UnfamiliarSpender,
        AllowanceAboveLimit,
        UnlimitedAllowance
    }

    uint256 public constant TRANSFER_TOPIC = uint256(keccak256("Transfer(address,address,uint256)"));
    uint256 public constant APPROVAL_TOPIC = uint256(keccak256("Approval(address,address,uint256)"));
    uint256 public constant MAX_OBSERVATIONS = 100;
    uint256 public constant MAX_TRUSTED_ADDRESSES = 32;

    address public immutable owner;
    uint256 public immutable sourceChain;
    address public immutable token;
    address public immutable watched;
    uint256 public transferLimit;
    uint256 public allowanceLimit;
    bool public strictSpender;
    uint256 public policyRevision;
    address[] private recipientList;
    address[] private spenderList;

    mapping(address => bool) public trustedRecipients;
    mapping(address => bool) public trustedSpenders;
    mapping(bytes32 => bool) public observed;
    mapping(Kind => mapping(Risk => uint256)) public count;
    bool public active;
    uint256 public remaining;

    event PolicyUpdated(
        uint256 indexed revision,
        uint256 transferLimit,
        uint256 allowanceLimit,
        bool strictSpender,
        address[] recipients,
        address[] spenders
    );
    event ObservationStarted(uint256 limit);
    event ObservationStopped();
    event RiskObserved(
        bytes32 indexed id,
        Kind indexed kind,
        address indexed counterparty,
        Risk risk,
        Reason reason,
        uint256 amount,
        uint256 sourceTxHash,
        uint256 logIndex,
        uint256 revision
    );

    constructor(
        uint256 sourceChain_,
        address token_,
        address watched_,
        uint256 transferLimit_,
        uint256 allowanceLimit_,
        bool strictSpender_,
        address[] memory recipients_,
        address[] memory spenders_
    ) payable {
        require(
            sourceChain_ == 11155111 && token_ != address(0) && watched_ != address(0), "invalid testnet configuration"
        );
        owner = msg.sender;
        sourceChain = sourceChain_;
        token = token_;
        watched = watched_;
        _replacePolicy(transferLimit_, allowanceLimit_, strictSpender_, recipients_, spenders_);
    }

    function trustedRecipientCount() external view returns (uint256) {
        return recipientList.length;
    }

    function trustedSpenderCount() external view returns (uint256) {
        return spenderList.length;
    }

    /// @notice Replace alert rules without changing subscription scope or granting token rights.
    /// @dev Policy applies from this transaction onward; past decisions and event identities stay unchanged.
    function updatePolicy(
        uint256 transferLimit_,
        uint256 allowanceLimit_,
        bool strictSpender_,
        address[] calldata recipients_,
        address[] calldata spenders_
    ) external onlyOwner {
        _replacePolicy(transferLimit_, allowanceLimit_, strictSpender_, recipients_, spenders_);
    }

    function _replacePolicy(
        uint256 transferLimit_,
        uint256 allowanceLimit_,
        bool strictSpender_,
        address[] memory recipients_,
        address[] memory spenders_
    ) private {
        require(
            recipients_.length <= MAX_TRUSTED_ADDRESSES && spenders_.length <= MAX_TRUSTED_ADDRESSES,
            "trust list too large"
        );
        // Changes are atomic. A failed validation rolls back all mapping and array changes.
        for (uint256 i; i < recipientList.length; ++i) {
            delete trustedRecipients[recipientList[i]];
        }
        for (uint256 i; i < spenderList.length; ++i) {
            delete trustedSpenders[spenderList[i]];
        }
        delete recipientList;
        delete spenderList;

        for (uint256 i; i < recipients_.length; ++i) {
            address account = recipients_[i];
            require(account != address(0) && !trustedRecipients[account], "invalid recipient");
            trustedRecipients[account] = true;
            recipientList.push(account);
        }
        for (uint256 i; i < spenders_.length; ++i) {
            address account = spenders_[i];
            require(account != address(0) && !trustedSpenders[account], "invalid spender");
            trustedSpenders[account] = true;
            spenderList.push(account);
        }

        transferLimit = transferLimit_;
        allowanceLimit = allowanceLimit_;
        strictSpender = strictSpender_;
        ++policyRevision;
        emit PolicyUpdated(policyRevision, transferLimit_, allowanceLimit_, strictSpender_, recipients_, spenders_);
    }

    modifier onlyOwner() {
        require(msg.sender == owner, "owner required");
        _;
    }

    /// @notice Enable the two exact subscriptions after funding the observer.
    function start(uint256 limit) external onlyOwner {
        require(!active && limit > 0 && limit <= MAX_OBSERVATIONS, "invalid observation limit/state");
        active = true;
        remaining = limit;
        uint256 walletTopic = uint256(uint160(watched));
        SYSTEM.subscribe(sourceChain, token, TRANSFER_TOPIC, walletTopic, REACTIVE_IGNORE, REACTIVE_IGNORE);
        SYSTEM.subscribe(sourceChain, token, APPROVAL_TOPIC, walletTopic, REACTIVE_IGNORE, REACTIVE_IGNORE);
        emit ObservationStarted(limit);
    }

    function pause() external onlyOwner {
        if (active) _stop();
    }

    function _stop() private {
        active = false;
        remaining = 0;
        uint256 walletTopic = uint256(uint160(watched));
        SYSTEM.unsubscribe(sourceChain, token, TRANSFER_TOPIC, walletTopic, REACTIVE_IGNORE, REACTIVE_IGNORE);
        SYSTEM.unsubscribe(sourceChain, token, APPROVAL_TOPIC, walletTopic, REACTIVE_IGNORE, REACTIVE_IGNORE);
        emit ObservationStopped();
    }

    function react(LogRecord calldata log_) external onlySystem {
        if (
            !active || remaining == 0 || log_.chainId != sourceChain || log_.contractAddress != token
                || log_.topic1 != uint256(uint160(watched)) || log_.topic2 > type(uint160).max || log_.opCode != 3
                || log_.data.length != 32 || (log_.topic0 != TRANSFER_TOPIC && log_.topic0 != APPROVAL_TOPIC)
        ) return;

        Kind kind = log_.topic0 == TRANSFER_TOPIC ? Kind.Transfer : Kind.Approval;
        uint256 amount = abi.decode(log_.data, (uint256));
        // ERC-20 zero-value transfers leave the observation quota unchanged.
        // Zero approvals must still be recorded because they describe a permission state.
        if (kind == Kind.Transfer && amount == 0) return;

        bytes32 id = keccak256(abi.encode(log_.chainId, log_.txHash, log_.logIndex));
        if (observed[id]) return;
        observed[id] = true;

        address counterparty = address(uint160(log_.topic2));
        (Risk risk, Reason reason) = _classify(kind, counterparty, amount);
        count[kind][risk]++;
        --remaining;
        emit RiskObserved(id, kind, counterparty, risk, reason, amount, log_.txHash, log_.logIndex, policyRevision);
        if (remaining == 0) _stop();
    }

    function _classify(Kind kind, address counterparty, uint256 amount) private view returns (Risk, Reason) {
        if (kind == Kind.Transfer) {
            if (counterparty == watched || trustedRecipients[counterparty]) return (Risk.Info, Reason.KnownRecipient);
            if (amount > transferLimit) return (Risk.High, Reason.TransferAboveLimit);
            return (Risk.Review, Reason.UnfamiliarRecipient);
        }
        if (amount == 0) return (Risk.Info, Reason.ZeroAllowance);
        if (amount == type(uint256).max) return (Risk.High, Reason.UnlimitedAllowance);
        if (amount > allowanceLimit) return (Risk.High, Reason.AllowanceAboveLimit);
        if (!trustedSpenders[counterparty]) {
            return (strictSpender ? Risk.High : Risk.Review, Reason.UnfamiliarSpender);
        }
        return (Risk.Info, Reason.ExpectedApproval);
    }
}
