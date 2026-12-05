// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {AbstractReactive} from "@reactive/src/base/AbstractReactive.sol";
import {ISystemContract} from "@reactive/src/interfaces/ISystemContract.sol";
import {RecoveryPolicy} from "./RecoveryPolicy.sol";

/// @notice Lasna engine requesting recovery of an explicitly opted-in Sepolia ERC-20.
contract AllowanceGuardianReactiveV2 is AbstractReactive {
    using RecoveryPolicy for RecoveryPolicy.Config;

    struct Risk {
        uint256 sourceBlock;
        uint256 txHash;
        uint256 logIndex;
        uint256 topic;
        address counterparty;
        uint256 amount;
    }

    RecoveryPolicy.Config private policy;
    address public immutable owner;
    bytes32 public immutable policyHash;
    address public guardian;
    bool public active;
    uint256 public remaining; // Risk decisions remaining; normal events do not consume this budget.
    uint256 public eventsRemaining; // Hard ceiling on distinct valid events, including zero-value deliveries.
    bool private transferSubscribed;
    bool private approvalSubscribed;
    mapping(bytes32 => bool) public observed;
    mapping(bytes32 => Risk) public risks;
    mapping(bytes32 => uint256) public callbackAttempts;
    uint64 public constant CALLBACK_GAS = 1_500_000;

    event RecoveryObserved(
        bytes32 indexed id, uint256 indexed topic, address indexed counterparty, uint256 amount, bool risk
    );
    event RecoveryCallback(bytes32 indexed id, uint256 attempt, bool requested);
    event RecoveryObservationStarted(uint256 quota);
    event RecoveryObservationStopped(bool cleanupPending);

    constructor(RecoveryPolicy.Config memory config_) payable {
        require(block.chainid == 5318007, "Lasna only");
        config_.validate();
        policy = config_;
        owner = msg.sender;
        policyHash = keccak256(abi.encode(config_));
    }

    function configuration() external view returns (RecoveryPolicy.Config memory) {
        return policy;
    }

    /// @notice Recompute from storage so clients can verify the immutable callback policy digest.
    function configurationHash() external view returns (bytes32) {
        return keccak256(abi.encode(policy));
    }

    modifier onlyOwner() {
        require(msg.sender == owner, "owner required");
        _;
    }

    /// @notice Single binding after the Sepolia Guardian is deployed and its policy checked.
    function bindGuardian(address guardian_) external onlyOwner {
        require(guardian == address(0) && guardian_ != address(0), "guardian already bound/zero");
        guardian = guardian_;
    }

    function cleanupPending() public view returns (bool) {
        return !active && (transferSubscribed || approvalSubscribed);
    }

    function start(uint256 quota) external onlyOwner {
        _start(quota, 1000);
    }

    function startWithBudget(uint256 quota, uint256 eventBudget) external onlyOwner {
        _start(quota, eventBudget);
    }

    function _start(uint256 quota, uint256 eventBudget) private {
        require(eventBudget >= quota && eventBudget <= 1000, "invalid event budget");
        require(guardian != address(0) && !active && !cleanupPending(), "binding/state unavailable");
        require(quota > 0 && quota <= 100 && block.timestamp < policy.expiresAt, "invalid quota/expiry");
        active = true;
        remaining = quota;
        eventsRemaining = eventBudget;
        uint256 walletTopic = uint256(uint160(policy.watched));
        SYSTEM.subscribe(
            11155111, policy.token, RecoveryPolicy.TRANSFER_TOPIC, walletTopic, REACTIVE_IGNORE, REACTIVE_IGNORE
        );
        transferSubscribed = true;
        SYSTEM.subscribe(
            11155111, policy.token, RecoveryPolicy.APPROVAL_TOPIC, walletTopic, REACTIVE_IGNORE, REACTIVE_IGNORE
        );
        approvalSubscribed = true;
        emit RecoveryObservationStarted(quota);
    }

    function pause() external onlyOwner {
        active = false;
        remaining = 0;
        eventsRemaining = 0;
        _cleanup();
        emit RecoveryObservationStopped(cleanupPending());
    }

    function _cleanup() private {
        uint256 walletTopic = uint256(uint160(policy.watched));
        if (transferSubscribed) {
            try SYSTEM.unsubscribe(
                11155111, policy.token, RecoveryPolicy.TRANSFER_TOPIC, walletTopic, REACTIVE_IGNORE, REACTIVE_IGNORE
            ) {
                transferSubscribed = false;
            } catch {}
        }
        if (approvalSubscribed) {
            try SYSTEM.unsubscribe(
                11155111, policy.token, RecoveryPolicy.APPROVAL_TOPIC, walletTopic, REACTIVE_IGNORE, REACTIVE_IGNORE
            ) {
                approvalSubscribed = false;
            } catch {}
        }
    }

    function react(LogRecord calldata log_) external onlySystem {
        if (!active || remaining == 0) return;
        if (block.timestamp >= policy.expiresAt) {
            active = false;
            remaining = 0;
            eventsRemaining = 0;
            _cleanup();
            emit RecoveryObservationStopped(cleanupPending());
            return;
        }
        if (
            log_.chainId != 11155111 || log_.contractAddress != policy.token
                || log_.topic1 != uint256(uint160(policy.watched)) || log_.topic2 > type(uint160).max
                || log_.opCode != 3 || log_.data.length != 32 || log_.txHash == 0
                || (log_.topic0 != RecoveryPolicy.TRANSFER_TOPIC && log_.topic0 != RecoveryPolicy.APPROVAL_TOPIC)
        ) return;
        uint256 amount = abi.decode(log_.data, (uint256));
        bytes32 id = RecoveryPolicy.eventId(policyHash, log_.txHash, log_.logIndex);
        if (observed[id]) return;
        observed[id] = true;
        --eventsRemaining;
        address counterparty = address(uint160(log_.topic2));
        bool risk = policy.isRisk(guardian, log_.topic0, counterparty, amount);
        emit RecoveryObserved(id, log_.topic0, counterparty, amount, risk);
        if (risk) {
            --remaining;
            risks[id] = Risk(log_.blockNumber, log_.txHash, log_.logIndex, log_.topic0, counterparty, amount);
            _request(id);
        }
        // Cleanup failure must not undo a risk decision or a callback request.
        if (remaining == 0 || eventsRemaining == 0) {
            active = false;
            _cleanup();
            emit RecoveryObservationStopped(cleanupPending());
        }
    }

    function retryCallback(bytes32 id) external onlyOwner {
        require(
            risks[id].amount > 0 && callbackAttempts[id] < 3 && block.timestamp < policy.expiresAt, "retry unavailable"
        );
        _request(id);
    }

    function _request(bytes32 id) private {
        Risk memory r = risks[id];
        uint256 attempt = ++callbackAttempts[id];
        try SYSTEM.requestCallbackV_1_0(
            ISystemContract.CallbackConfiguration_V_1_0({
                chainId: 11155111,
                recipient: guardian,
                gasLimit: CALLBACK_GAS,
                payload: abi.encodeWithSignature(
                    "recover(address,bytes32,uint256,uint256,uint256,uint256,address,uint256)",
                    address(0),
                    policyHash,
                    r.sourceBlock,
                    r.txHash,
                    r.logIndex,
                    r.topic,
                    r.counterparty,
                    r.amount
                )
            })
        ) {
            emit RecoveryCallback(id, attempt, true);
        } catch {
            emit RecoveryCallback(id, attempt, false);
        }
    }
}
