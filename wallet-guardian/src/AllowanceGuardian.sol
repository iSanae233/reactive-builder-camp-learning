// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {AbstractCallback} from "@reactive/src/base/AbstractCallback.sol";
import {IPayable} from "@reactive/src/interfaces/IPayable.sol";
import {RecoveryPolicy} from "./RecoveryPolicy.sol";

interface IRecoveryToken {
    function balanceOf(address who) external view returns (uint256);
    function allowance(address owner, address spender) external view returns (uint256);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

/// @notice Opt-in Sepolia recovery of an owner's explicitly approved ERC-20 balance.
/// @dev Fixed token, watched owner and cold wallet. Finite allowance/cap, <=30 day expiry,
/// one successful recovery per deployment. Holds no user tokens; no arbitrary-call API.
contract AllowanceGuardian is AbstractCallback {
    using RecoveryPolicy for RecoveryPolicy.Config;

    RecoveryPolicy.Config private policy;
    bytes32 public immutable policyHash;
    address public immutable owner;
    address public immutable token;
    address public immutable coldWallet;
    uint256 public immutable maxRecovery;
    uint256 public immutable expiresAt;
    bool public armed;
    bool public activated;
    bool public cancelled;
    bool public recovered;
    uint256 public armedAtBlock;
    uint256 public protectedAmount;
    mapping(bytes32 => bool) public accepted;
    bool private entered;

    event RecoveryArmed(uint256 indexed sourceBlock, uint256 allowance, uint256 cap, uint256 expiresAt);
    event RecoveryCancelled();
    event RiskAccepted(bytes32 indexed id, uint256 sourceBlock, uint256 txHash, uint256 logIndex);
    event RecoveryResult(bytes32 indexed id, bool success, uint256 amount, string reason);

    constructor(IPayable proxy, address reactive_, RecoveryPolicy.Config memory config_)
        payable
        AbstractCallback(proxy, reactive_)
    {
        require(block.chainid == 11155111, "Sepolia only");
        config_.validate();
        require(address(proxy).code.length > 0 && reactive_ != address(0), "invalid callback route");
        require(config_.token.code.length > 0 && config_.coldWallet != address(this), "invalid token/destination");
        policy = config_;
        policyHash = keccak256(abi.encode(config_));
        owner = config_.watched;
        token = config_.token;
        coldWallet = config_.coldWallet;
        maxRecovery = config_.maxRecovery;
        expiresAt = config_.expiresAt;
    }

    function configuration() external view returns (RecoveryPolicy.Config memory) {
        return policy;
    }

    modifier onlyOwner() {
        require(msg.sender == owner, "wallet owner required");
        _;
    }

    modifier nonReentrant() {
        require(!entered, "reentrant");
        entered = true;
        _;
        entered = false;
    }

    /// @notice The actual token owner must activate; deploying or approving alone is insufficient.
    function arm() external onlyOwner nonReentrant {
        require(!activated && !cancelled && block.timestamp < expiresAt, "not activatable");
        uint256 approved = IRecoveryToken(token).allowance(owner, address(this));
        require(approved > 0 && approved <= maxRecovery, "approve a positive bounded amount first");
        activated = true;
        armed = true;
        armedAtBlock = block.number;
        emit RecoveryArmed(block.number, approved, maxRecovery, expiresAt);
    }

    /// @notice Permanently disable this deployment; also revoke its token allowance in the wallet.
    function disarm() external onlyOwner nonReentrant {
        armed = false;
        cancelled = true;
        emit RecoveryCancelled();
    }

    function recover(
        address reactive_,
        bytes32 policyHash_,
        uint256 sourceBlock,
        uint256 txHash,
        uint256 logIndex,
        uint256 topic,
        address counterparty,
        uint256 amount
    ) external onlyServiceProvider onlyCallbackSender(reactive_) nonReentrant {
        require(policyHash_ == policyHash, "policy mismatch");
        bytes32 id = RecoveryPolicy.eventId(policyHash, txHash, logIndex);
        if (!armed || recovered || cancelled || block.timestamp >= expiresAt) return;
        // The token owner consented at armedAtBlock. Historical events before that
        // boundary (including earlier logs in the arm block) cannot initiate recovery.
        if (sourceBlock <= armedAtBlock || sourceBlock > block.number || txHash == 0) return;
        if (!policy.isRisk(address(this), topic, counterparty, amount) || accepted[id]) return;
        accepted[id] = true;
        emit RiskAccepted(id, sourceBlock, txHash, logIndex);
        _recover(id);
    }

    /// @notice Retry only an already authenticated risk, after fixing balance/allowance/token failure.
    function retry(bytes32 id) external onlyOwner nonReentrant {
        require(accepted[id] && armed && !recovered && !cancelled && block.timestamp < expiresAt, "retry unavailable");
        _recover(id);
    }

    function _recover(bytes32 id) private {
        uint256 balance;
        uint256 approved;
        try IRecoveryToken(token).balanceOf(owner) returns (uint256 v) {
            balance = v;
        } catch {
            emit RecoveryResult(id, false, 0, "balance unavailable");
            return;
        }
        try IRecoveryToken(token).allowance(owner, address(this)) returns (uint256 v) {
            approved = v;
        } catch {
            emit RecoveryResult(id, false, 0, "allowance unavailable");
            return;
        }
        uint256 amount = balance < approved ? balance : approved;
        if (amount > maxRecovery) amount = maxRecovery;
        if (amount == 0) {
            emit RecoveryResult(id, false, 0, "no balance or permission");
            return;
        }
        // Atomic rollback includes tokens that move balances then return false, or
        // do not transfer the exact standard ERC-20 amount. No fee-on-transfer support.
        armed = false;
        try this.executeRecovery(amount) {
            recovered = true;
            protectedAmount = amount;
            emit RecoveryResult(id, true, amount, "recovered to fixed cold wallet");
        } catch {
            armed = true;
            emit RecoveryResult(id, false, 0, "token transfer failed");
        }
    }

    function executeRecovery(uint256 amount) external {
        require(msg.sender == address(this) && entered && !armed, "self only");
        IRecoveryToken asset = IRecoveryToken(token);
        uint256 beforeOwner = asset.balanceOf(owner);
        uint256 beforeCold = asset.balanceOf(coldWallet);
        (bool ok, bytes memory result) =
            token.call(abi.encodeCall(IRecoveryToken.transferFrom, (owner, coldWallet, amount)));
        require(ok && (result.length == 0 || (result.length == 32 && abi.decode(result, (bool)))), "token refused");
        require(
            asset.balanceOf(owner) == beforeOwner - amount && asset.balanceOf(coldWallet) == beforeCold + amount,
            "nonstandard transfer"
        );
    }
}
