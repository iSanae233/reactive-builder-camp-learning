// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {ConfigurableWalletRiskObserver} from "../src/ConfigurableWalletRiskObserver.sol";
import {IReactive} from "@reactive/src/interfaces/IReactive.sol";
import {ObserverSubscriptionMock} from "./WalletRiskObserver.t.sol";
import {VmGuardian} from "./helpers/GuardianMocks.sol";

contract ConfigurableWalletRiskObserverTest {
    VmGuardian constant vm = VmGuardian(address(uint160(uint256(keccak256("hevm cheat code")))));
    address constant SYSTEM = 0x8888888888888888888888888888888888888888;
    address constant TOKEN = address(0xCA11);
    address constant WALLET = address(0xA11CE);
    address constant TRUSTED = address(0xB0B);
    address constant NEW_TRUSTED = address(0xCAFE);
    ConfigurableWalletRiskObserver observer;

    event RiskObserved(
        bytes32 indexed id,
        ConfigurableWalletRiskObserver.Kind indexed kind,
        address indexed counterparty,
        ConfigurableWalletRiskObserver.Risk risk,
        ConfigurableWalletRiskObserver.Reason reason,
        uint256 amount,
        uint256 sourceTxHash,
        uint256 logIndex,
        uint256 revision
    );

    function setUp() public {
        vm.etch(SYSTEM, address(new ObserverSubscriptionMock()).code);
        observer = new ConfigurableWalletRiskObserver(
            11155111, TOKEN, WALLET, 10 ether, 2 ether, false, list(TRUSTED), list(TRUSTED)
        );
    }

    function list(address entry) private pure returns (address[] memory result) {
        result = new address[](1);
        result[0] = entry;
    }

    function transfer(uint256 txHash, address target, uint256 amount) private {
        IReactive.LogRecord memory r;
        r.chainId = 11155111;
        r.contractAddress = TOKEN;
        r.topic0 = observer.TRANSFER_TOPIC();
        r.topic1 = uint256(uint160(WALLET));
        r.topic2 = uint256(uint160(target));
        r.data = abi.encode(amount);
        r.opCode = 3;
        r.txHash = txHash;
        r.logIndex = 1;
        vm.prank(SYSTEM);
        observer.react(r);
    }

    function approve(uint256 txHash, address target, uint256 amount) private {
        IReactive.LogRecord memory r;
        r.chainId = 11155111;
        r.contractAddress = TOKEN;
        r.topic0 = observer.APPROVAL_TOPIC();
        r.topic1 = uint256(uint160(WALLET));
        r.topic2 = uint256(uint160(target));
        r.data = abi.encode(amount);
        r.opCode = 3;
        r.txHash = txHash;
        r.logIndex = 1;
        vm.prank(SYSTEM);
        observer.react(r);
    }

    function testStandardERC20SubscriptionFilters() public {
        uint256 transferTopic = uint256(keccak256("Transfer(address,address,uint256)"));
        uint256 approvalTopic = uint256(keccak256("Approval(address,address,uint256)"));
        uint256 walletTopic = uint256(uint160(WALLET));
        uint256 ignore = 0xa65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ad;
        ObserverSubscriptionMock system = ObserverSubscriptionMock(SYSTEM);

        require(observer.TRANSFER_TOPIC() == transferTopic);
        require(observer.APPROVAL_TOPIC() == approvalTopic);
        observer.start(2);
        bytes32 transferFilter =
            keccak256(abi.encode(uint256(11155111), TOKEN, transferTopic, walletTopic, ignore, ignore));
        bytes32 approvalFilter =
            keccak256(abi.encode(uint256(11155111), TOKEN, approvalTopic, walletTopic, ignore, ignore));
        require(system.subscribed(transferFilter) && system.subscribed(approvalFilter));
        require(system.activeSubscriptions() == 2);

        observer.pause();
        require(!system.subscribed(transferFilter) && !system.subscribed(approvalFilter));
        require(system.activeSubscriptions() == 0);
    }

    function testOwnerMayReviseActiveRulesWithoutChangingQuotaOrSubscription() public {
        observer.start(4);
        require(observer.policyRevision() == 1);
        transfer(1, TRUSTED, 20 ether);
        require(observer.remaining() == 3);
        observer.updatePolicy(5 ether, 1 ether, true, list(NEW_TRUSTED), list(NEW_TRUSTED));
        require(observer.policyRevision() == 2 && observer.active() && observer.remaining() == 3);
        require(ObserverSubscriptionMock(SYSTEM).activeSubscriptions() == 2);
        require(!observer.trustedRecipients(TRUSTED) && observer.trustedRecipients(NEW_TRUSTED));
        require(!observer.trustedSpenders(TRUSTED) && observer.trustedSpenders(NEW_TRUSTED));
        require(observer.trustedRecipientCount() == 1 && observer.trustedSpenderCount() == 1);
        transfer(1, TRUSTED, 20 ether);
        require(observer.remaining() == 3); // Prior event remains deduplicated.
        vm.expectEmit(true, true, true, true, address(observer));
        emit RiskObserved(
            keccak256(abi.encode(uint256(11155111), uint256(2), uint256(1))),
            ConfigurableWalletRiskObserver.Kind.Transfer,
            TRUSTED,
            ConfigurableWalletRiskObserver.Risk.High,
            ConfigurableWalletRiskObserver.Reason.TransferAboveLimit,
            20 ether,
            2,
            1,
            2
        );
        transfer(2, TRUSTED, 20 ether);
        transfer(3, NEW_TRUSTED, 20 ether);
        require(
            observer.count(ConfigurableWalletRiskObserver.Kind.Transfer, ConfigurableWalletRiskObserver.Risk.Info) == 2
        );
        require(
            observer.count(ConfigurableWalletRiskObserver.Kind.Transfer, ConfigurableWalletRiskObserver.Risk.High) == 1
        );
        require(observer.remaining() == 1);
    }

    function testInvalidPolicyPreservesExistingRules() public {
        address[] memory duplicates = new address[](2);
        duplicates[0] = NEW_TRUSTED;
        duplicates[1] = NEW_TRUSTED;
        vm.expectRevert();
        observer.updatePolicy(1, 1, true, duplicates, new address[](0));
        require(observer.policyRevision() == 1 && observer.transferLimit() == 10 ether);
        require(observer.trustedRecipients(TRUSTED) && !observer.trustedRecipients(NEW_TRUSTED));
    }

    function testOnlyOwnerCanChangePolicy() public {
        vm.prank(NEW_TRUSTED);
        vm.expectRevert();
        observer.updatePolicy(1, 1, true, new address[](0), new address[](0));
        require(observer.policyRevision() == 1);
    }

    function testEmptyListsReplaceOldLists() public {
        observer.updatePolicy(5 ether, 1 ether, false, new address[](0), new address[](0));
        require(observer.trustedRecipientCount() == 0 && observer.trustedSpenderCount() == 0);
        require(!observer.trustedRecipients(TRUSTED) && !observer.trustedSpenders(TRUSTED));
        require(observer.policyRevision() == 2);
    }

    function testApprovalPolicyUpdatesAndAutomaticUnsubscribe() public {
        observer.start(4);
        approve(1, NEW_TRUSTED, 1 ether); // Review before the strict rule.
        observer.updatePolicy(10 ether, 2 ether, true, list(TRUSTED), list(TRUSTED));
        approve(2, NEW_TRUSTED, 1 ether); // High under the new rule.
        approve(3, TRUSTED, 0); // Info, including a permission state of zero.
        approve(4, TRUSTED, type(uint256).max); // High unlimited allowance.
        require(
            observer.count(ConfigurableWalletRiskObserver.Kind.Approval, ConfigurableWalletRiskObserver.Risk.Review)
                == 1
        );
        require(
            observer.count(ConfigurableWalletRiskObserver.Kind.Approval, ConfigurableWalletRiskObserver.Risk.High) == 2
        );
        require(
            observer.count(ConfigurableWalletRiskObserver.Kind.Approval, ConfigurableWalletRiskObserver.Risk.Info) == 1
        );
        require(!observer.active() && observer.remaining() == 0);
        require(ObserverSubscriptionMock(SYSTEM).activeSubscriptions() == 0);
    }

    function testZeroTransfersDoNotConsumeQuotaAndPauseStopsObservation() public {
        observer.start(2);
        transfer(1, NEW_TRUSTED, 0);
        require(observer.remaining() == 2);
        observer.pause();
        transfer(2, NEW_TRUSTED, 20 ether);
        require(observer.remaining() == 0 && !observer.active());
        require(
            observer.count(ConfigurableWalletRiskObserver.Kind.Transfer, ConfigurableWalletRiskObserver.Risk.High) == 0
        );
    }

    function testPolicyBoundedListsAndZeroAddresses() public {
        vm.expectRevert();
        observer.updatePolicy(1, 1, true, new address[](33), new address[](0));
        vm.expectRevert();
        observer.updatePolicy(1, 1, true, list(address(0)), new address[](0));
        require(observer.policyRevision() == 1 && observer.trustedRecipientCount() == 1);
    }
}
