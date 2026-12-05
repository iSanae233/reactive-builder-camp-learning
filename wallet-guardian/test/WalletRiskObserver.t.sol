// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {WalletRiskObserver} from "../src/WalletRiskObserver.sol";
import {IReactive} from "@reactive/src/interfaces/IReactive.sol";
import {VmGuardian} from "./helpers/GuardianMocks.sol";

contract ObserverSubscriptionMock {
    mapping(bytes32 => bool) public subscribed;
    uint256 public activeSubscriptions;

    function subscribe(uint256 c, address a, uint256 t0, uint256 t1, uint256 t2, uint256 t3) external {
        bytes32 id = keccak256(abi.encode(c, a, t0, t1, t2, t3));
        require(!subscribed[id]);
        subscribed[id] = true;
        ++activeSubscriptions;
    }

    function unsubscribe(uint256 c, address a, uint256 t0, uint256 t1, uint256 t2, uint256 t3) external {
        bytes32 id = keccak256(abi.encode(c, a, t0, t1, t2, t3));
        require(subscribed[id]);
        subscribed[id] = false;
        --activeSubscriptions;
    }
}

contract WalletRiskObserverTest {
    VmGuardian constant vm = VmGuardian(address(uint160(uint256(keccak256("hevm cheat code")))));
    address constant SYSTEM = 0x8888888888888888888888888888888888888888;
    address constant TOKEN = address(0xCA11);
    address constant WALLET = address(0xA11CE);
    address constant RECIPIENT = address(0xB0B);
    address constant SPENDER = address(0xCAFE);
    address constant OTHER = address(0x1234);
    uint256 constant CHAIN = 11155111;
    WalletRiskObserver observer;

    event RiskObserved(
        bytes32 indexed id,
        WalletRiskObserver.Kind indexed kind,
        address indexed counterparty,
        WalletRiskObserver.Risk risk,
        WalletRiskObserver.Reason reason,
        uint256 amount,
        uint256 sourceTxHash,
        uint256 logIndex
    );

    function setUp() public {
        vm.etch(SYSTEM, address(new ObserverSubscriptionMock()).code);
        observer = deploy(false);
    }

    function deploy(bool strict) private returns (WalletRiskObserver) {
        address[] memory recipients = new address[](1);
        recipients[0] = RECIPIENT;
        address[] memory spenders = new address[](1);
        spenders[0] = SPENDER;
        return new WalletRiskObserver(CHAIN, TOKEN, WALLET, 10 ether, 2 ether, strict, recipients, spenders);
    }

    function record(uint256 topic, address target, uint256 amount, uint256 txHash)
        private
        pure
        returns (IReactive.LogRecord memory log_)
    {
        log_.chainId = CHAIN;
        log_.contractAddress = TOKEN;
        log_.topic0 = topic;
        log_.topic1 = uint256(uint160(WALLET));
        log_.topic2 = uint256(uint160(target));
        log_.data = abi.encode(amount);
        log_.opCode = 3;
        log_.txHash = txHash;
        log_.logIndex = 4;
    }

    function deliver(IReactive.LogRecord memory log_) private {
        vm.prank(SYSTEM);
        observer.react(log_);
    }

    function testTransferThresholdClassificationsAndEvidence() public {
        observer.start(3);
        deliver(record(observer.TRANSFER_TOPIC(), RECIPIENT, 100 ether, 1));
        deliver(record(observer.TRANSFER_TOPIC(), OTHER, 10 ether, 2));
        bytes32 id = keccak256(abi.encode(CHAIN, uint256(3), uint256(4)));
        vm.expectEmit(true, true, true, true, address(observer));
        emit RiskObserved(
            id,
            WalletRiskObserver.Kind.Transfer,
            OTHER,
            WalletRiskObserver.Risk.High,
            WalletRiskObserver.Reason.TransferAboveLimit,
            11 ether,
            3,
            4
        );
        deliver(record(observer.TRANSFER_TOPIC(), OTHER, 11 ether, 3));
        require(observer.count(WalletRiskObserver.Kind.Transfer, WalletRiskObserver.Risk.Info) == 1);
        require(observer.count(WalletRiskObserver.Kind.Transfer, WalletRiskObserver.Risk.Review) == 1);
        require(observer.count(WalletRiskObserver.Kind.Transfer, WalletRiskObserver.Risk.High) == 1);
        require(!observer.active() && observer.remaining() == 0);
        require(ObserverSubscriptionMock(SYSTEM).activeSubscriptions() == 0);
    }

    function testApprovalClassifications() public {
        observer.start(5);
        deliver(record(observer.APPROVAL_TOPIC(), SPENDER, 2 ether, 1));
        deliver(record(observer.APPROVAL_TOPIC(), OTHER, 1 ether, 2));
        deliver(record(observer.APPROVAL_TOPIC(), SPENDER, 3 ether, 3));
        deliver(record(observer.APPROVAL_TOPIC(), SPENDER, type(uint256).max, 4));
        deliver(record(observer.APPROVAL_TOPIC(), OTHER, 0, 5));
        require(observer.count(WalletRiskObserver.Kind.Approval, WalletRiskObserver.Risk.Info) == 2);
        require(observer.count(WalletRiskObserver.Kind.Approval, WalletRiskObserver.Risk.Review) == 1);
        require(observer.count(WalletRiskObserver.Kind.Approval, WalletRiskObserver.Risk.High) == 2);
        require(!observer.active());
    }

    function testStrictSpenderPolicy() public {
        observer = deploy(true);
        observer.start(1);
        deliver(record(observer.APPROVAL_TOPIC(), OTHER, 1 ether, 1));
        require(observer.count(WalletRiskObserver.Kind.Approval, WalletRiskObserver.Risk.High) == 1);
    }

    function testZeroTransfersAndDuplicatesPreserveQuota() public {
        observer.start(2);
        deliver(record(observer.TRANSFER_TOPIC(), OTHER, 0, 1));
        require(observer.remaining() == 2);
        IReactive.LogRecord memory log_ = record(observer.TRANSFER_TOPIC(), OTHER, 11 ether, 2);
        deliver(log_);
        deliver(log_);
        require(observer.remaining() == 1);
        deliver(record(observer.APPROVAL_TOPIC(), OTHER, 0, 3));
        require(!observer.active());
    }

    function testUnrelatedAndMalformedLogsPreserveQuota() public {
        observer.start(2);
        IReactive.LogRecord memory log_ = record(observer.TRANSFER_TOPIC(), OTHER, 1 ether, 1);
        log_.chainId = 1;
        deliver(log_);
        log_.chainId = CHAIN;
        log_.contractAddress = OTHER;
        deliver(log_);
        log_.contractAddress = TOKEN;
        log_.topic1 = 0;
        deliver(log_);
        log_.topic1 = uint256(uint160(WALLET));
        log_.data = hex"01";
        deliver(log_);
        require(observer.remaining() == 2 && observer.active());
    }

    function testOwnerAndSystemAuthorization() public {
        vm.prank(OTHER);
        vm.expectRevert();
        observer.start(1);
        observer.start(1);
        IReactive.LogRecord memory log_ = record(observer.TRANSFER_TOPIC(), OTHER, 1 ether, 1);
        vm.expectRevert();
        observer.react(log_);
        vm.prank(OTHER);
        vm.expectRevert();
        observer.pause();
        require(observer.remaining() == 1);
    }

    function testPauseAndRestartKeepsPriorEventIdentity() public {
        observer.start(3);
        require(ObserverSubscriptionMock(SYSTEM).activeSubscriptions() == 2);
        IReactive.LogRecord memory log_ = record(observer.TRANSFER_TOPIC(), OTHER, 1 ether, 1);
        deliver(log_);
        observer.pause();
        require(!observer.active() && ObserverSubscriptionMock(SYSTEM).activeSubscriptions() == 0);
        observer.start(2);
        deliver(log_);
        require(observer.remaining() == 2 && observer.active());
        observer.pause();
        require(ObserverSubscriptionMock(SYSTEM).activeSubscriptions() == 0);
    }

    function testRejectsZeroAndExcessiveQuota() public {
        vm.expectRevert();
        observer.start(0);
        vm.expectRevert();
        observer.start(101);
        require(!observer.active());
    }
}
