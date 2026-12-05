// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {AbstractReactive} from "@reactive/src/base/AbstractReactive.sol";

/// @notice Records approval risk without moving the monitored ERC-20 or requesting a protection callback.
contract ApprovalRiskObserver is AbstractReactive {
    enum Risk {
        ZeroAllowance,
        Expected,
        Review,
        High
    }

    uint256 public constant APPROVAL_TOPIC = uint256(keccak256("Approval(address,address,uint256)"));
    address public immutable owner;
    uint256 public immutable sourceChain;
    address public immutable token;
    address public immutable watched;
    address public immutable trustedSpender;
    uint256 public immutable allowanceLimit;
    uint256 public remaining;
    bool public started;
    mapping(bytes32 => bool) public observed;
    mapping(Risk => uint256) public count;

    event ApprovalObserved(
        bytes32 indexed id, address indexed spender, Risk risk, uint256 amount, uint256 sourceTxHash, uint256 logIndex
    );

    constructor(uint256 chain, address token_, address watched_, address trusted_, uint256 limit) payable {
        require(chain != 0 && token_ != address(0) && watched_ != address(0), "zero config");
        require(trusted_ != address(0) && limit > 0 && limit < type(uint256).max, "invalid policy");
        owner = msg.sender;
        sourceChain = chain;
        token = token_;
        watched = watched_;
        trustedSpender = trusted_;
        allowanceLimit = limit;
    }

    function start(uint256 limit) external {
        require(msg.sender == owner && !started, "owner / started");
        require(limit > 0 && limit <= 100, "invalid observation limit");
        started = true;
        remaining = limit;
        SYSTEM.subscribe(
            sourceChain, token, APPROVAL_TOPIC, uint256(uint160(watched)), REACTIVE_IGNORE, REACTIVE_IGNORE
        );
    }

    function pause() external {
        require(msg.sender == owner, "owner");
        if (remaining == 0) return;
        remaining = 0;
        _unsubscribe();
    }

    function _unsubscribe() private {
        SYSTEM.unsubscribe(
            sourceChain, token, APPROVAL_TOPIC, uint256(uint160(watched)), REACTIVE_IGNORE, REACTIVE_IGNORE
        );
    }

    function react(LogRecord calldata log_) external onlySystem {
        if (
            remaining == 0 || log_.chainId != sourceChain || log_.contractAddress != token
                || log_.topic0 != APPROVAL_TOPIC || log_.topic1 != uint256(uint160(watched))
                || log_.topic2 > type(uint160).max || log_.opCode != 3 || log_.data.length != 32
        ) return;
        bytes32 id = keccak256(abi.encode(log_.chainId, log_.txHash, log_.logIndex));
        if (observed[id]) return;
        observed[id] = true;
        remaining--;
        if (remaining == 0) _unsubscribe();
        address spender = address(uint160(log_.topic2));
        uint256 amount = abi.decode(log_.data, (uint256));
        Risk risk = Risk.Expected;
        if (amount == 0) risk = Risk.ZeroAllowance;
        else if (amount > allowanceLimit) risk = Risk.High;
        else if (spender != trustedSpender) risk = Risk.Review;
        count[risk]++;
        emit ApprovalObserved(id, spender, risk, amount, log_.txHash, log_.logIndex);
    }
}
