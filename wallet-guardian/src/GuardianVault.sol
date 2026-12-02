// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {AbstractCallback} from "@reactive/src/base/AbstractCallback.sol";
import {IPayable} from "@reactive/src/interfaces/IPayable.sol";

interface IGuardianToken {
    function balanceOf(address who) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
}

/// @notice Callback receiver and isolated test-token vault. One successful protection only.
contract GuardianVault is AbstractCallback {
    address public immutable owner;
    IGuardianToken public immutable token;
    address public immutable safe;
    uint256 public immutable transferCap;
    bool public armed = true;
    uint256 public alertCount;
    uint256 public protectedAmount;
    mapping(bytes32 => bool) public alerted;
    bool private entered;

    event Alert(bytes32 indexed eventId, uint256 sourceTxHash, uint256 logIndex, address to, uint256 amount);
    event ProtectionResult(bytes32 indexed eventId, bool success, uint256 amount, string reason);
    event OwnerRecovery(uint256 amount);

    constructor(IPayable proxy, address reactive_, address token_, address safe_, uint256 cap)
        payable
        AbstractCallback(proxy, reactive_)
    {
        require(
            address(proxy) != address(0) && reactive_ != address(0) && token_.code.length > 0 && safe_ != address(0)
                && safe_ != address(this) && cap > 0,
            "invalid config"
        );
        owner = msg.sender;
        token = IGuardianToken(token_);
        safe = safe_;
        transferCap = cap;
    }

    modifier nonReentrant() {
        require(!entered, "reentrant");
        entered = true;
        _;
        entered = false;
    }

    function protect(address reactive_, uint256 chainId, uint256 txHash, uint256 logIndex, address to, uint256 amount)
        external
        onlyServiceProvider
        onlyCallbackSender(reactive_)
        nonReentrant
    {
        require(chainId == 11155111 && amount > 0, "invalid source");
        bytes32 id = keccak256(abi.encode(chainId, txHash, logIndex));
        if (alerted[id]) return;
        alerted[id] = true;
        alertCount++;
        emit Alert(id, txHash, logIndex, to, amount);
        _protect(id);
    }

    /// @notice Owner may retry a recorded failure; this cannot redirect assets.
    function retry(bytes32 id) external nonReentrant {
        require(msg.sender == owner && alerted[id] && armed, "retry not allowed");
        _protect(id);
    }

    function pauseProtection() external {
        require(msg.sender == owner, "owner");
        armed = false;
    }

    /// @notice Recover test funds after delivery failure; fixed token and destination only.
    /// @dev Manual recovery is distinct from a successful Reactive protection.
    function recoverToSafe() external nonReentrant {
        require(msg.sender == owner, "owner");
        uint256 balance = token.balanceOf(address(this));
        require(balance > 0, "empty vault");
        uint256 amount = balance < transferCap ? balance : transferCap;
        armed = false;
        this.executeTransfer(amount);
        emit OwnerRecovery(amount);
    }

    function _protect(bytes32 id) private {
        if (!armed) {
            emit ProtectionResult(id, false, 0, "disarmed");
            return;
        }
        uint256 balance;
        try token.balanceOf(address(this)) returns (uint256 reportedBalance) {
            balance = reportedBalance;
        } catch {
            emit ProtectionResult(id, false, 0, "balance query failed");
            return;
        }
        uint256 value = balance < transferCap ? balance : transferCap;
        if (value == 0) {
            emit ProtectionResult(id, false, 0, "empty vault");
            return;
        }
        // A separate call frame rolls back even a token that transfers and returns false.
        try this.executeTransfer(value) {
            armed = false;
            protectedAmount = value;
            emit ProtectionResult(id, true, value, "protected");
        } catch {
            emit ProtectionResult(id, false, 0, "transfer failed");
        }
    }

    function executeTransfer(uint256 amount) external {
        require(msg.sender == address(this), "self only");
        require(token.transfer(safe, amount), "token refused");
    }
}
