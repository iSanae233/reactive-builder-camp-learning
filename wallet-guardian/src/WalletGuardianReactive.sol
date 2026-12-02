// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {AbstractReactive} from "@reactive/src/base/AbstractReactive.sol";
import {IReactive} from "@reactive/src/interfaces/IReactive.sol";
import {ISystemContract} from "@reactive/src/interfaces/ISystemContract.sol";

/// @notice One-wallet, one-token Sepolia guardian. Positive-value observations consume quota.
contract WalletGuardianReactive is AbstractReactive {
    uint256 public constant SOURCE_CHAIN = 11155111;
    uint256 public constant TRANSFER_TOPIC = uint256(keccak256("Transfer(address,address,uint256)"));
    address public immutable owner;
    address public immutable token;
    address public immutable watched;
    address public immutable trusted;
    address public recipient;
    uint256 public remaining;
    uint64 public callbackGasLimit = 2_000_000;
    mapping(bytes32 => bool) public observed;

    event Observation(bytes32 indexed eventId, address indexed to, uint256 amount, bool suspicious);
    event ProtectionRequested(bytes32 indexed eventId, uint256 sourceTxHash, uint256 logIndex);
    event CallbackGasLimitChanged(uint64 gasLimit);

    constructor(address token_, address watched_, address trusted_) payable {
        require(token_ != address(0) && watched_ != address(0) && trusted_ != address(0), "zero config");
        owner = msg.sender;
        token = token_;
        watched = watched_;
        trusted = trusted_;
        // Activate only after a destination is configured.
    }

    function configureAndStart(address recipient_, uint256 limit) external {
        require(msg.sender == owner && recipient == address(0), "owner / already configured");
        require(recipient_ != address(0) && limit > 0 && limit <= 10, "invalid config");
        recipient = recipient_;
        remaining = limit;
        SYSTEM.subscribe(
            SOURCE_CHAIN, token, TRANSFER_TOPIC, uint256(uint160(watched)), REACTIVE_IGNORE, REACTIVE_IGNORE
        );
    }

    function setCallbackGasLimit(uint64 gasLimit) external {
        require(msg.sender == owner, "owner");
        require(gasLimit >= 1_000_000 && gasLimit <= 3_000_000, "gas limit out of bounds");
        callbackGasLimit = gasLimit;
        emit CallbackGasLimitChanged(gasLimit);
    }

    function pause() external {
        require(msg.sender == owner, "owner");
        if (remaining == 0) return;
        remaining = 0;
        _unsubscribe();
    }

    function _unsubscribe() private {
        SYSTEM.unsubscribe(
            SOURCE_CHAIN, token, TRANSFER_TOPIC, uint256(uint160(watched)), REACTIVE_IGNORE, REACTIVE_IGNORE
        );
    }

    /// @inheritdoc IReactive
    function react(LogRecord calldata log_) external onlySystem {
        if (
            remaining == 0 || log_.chainId != SOURCE_CHAIN || log_.contractAddress != token
                || log_.topic0 != TRANSFER_TOPIC || log_.topic1 != uint256(uint160(watched))
                || log_.topic2 > type(uint160).max || log_.opCode != 3 || log_.data.length != 32
        ) return;
        uint256 amount = abi.decode(log_.data, (uint256));
        if (amount == 0) return;
        bytes32 id = keccak256(abi.encode(log_.chainId, log_.txHash, log_.logIndex));
        if (observed[id]) return;
        observed[id] = true;
        remaining--;
        if (remaining == 0) _unsubscribe();
        address to = address(uint160(log_.topic2));
        bool suspicious = to != trusted && to != watched;
        emit Observation(id, to, amount, suspicious);
        if (!suspicious) return;
        emit ProtectionRequested(id, log_.txHash, log_.logIndex);
        SYSTEM.requestCallbackV_1_0(
            ISystemContract.CallbackConfiguration_V_1_0({
                chainId: SOURCE_CHAIN,
                recipient: recipient,
                gasLimit: callbackGasLimit,
                payload: abi.encodeWithSignature(
                    "protect(address,uint256,uint256,uint256,address,uint256)",
                    address(0),
                    log_.chainId,
                    log_.txHash,
                    log_.logIndex,
                    to,
                    amount
                )
            })
        );
    }
}
