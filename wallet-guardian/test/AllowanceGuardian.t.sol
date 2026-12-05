// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {AllowanceGuardian} from "../src/AllowanceGuardian.sol";
import {AllowanceGuardianReactive} from "../src/AllowanceGuardianReactive.sol";
import {RecoveryPolicy} from "../src/RecoveryPolicy.sol";
import {IReactive} from "@reactive/src/interfaces/IReactive.sol";
import {ISystemContract} from "@reactive/src/interfaces/ISystemContract.sol";
import {IPayable} from "@reactive/src/interfaces/IPayable.sol";

interface VmRecovery {
    function chainId(uint256) external;
    function roll(uint256) external;
    function warp(uint256) external;
    function etch(address, bytes calldata) external;
    function prank(address) external;
    function expectRevert() external;
}

contract RecoveryTokenMock {
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    bool public refuse;
    bool public fee;
    bool public noReturn;

    function mint(address to, uint256 value) external {
        balanceOf[to] += value;
    }

    function setBehavior(bool refuse_, bool fee_, bool noReturn_) external {
        refuse = refuse_;
        fee = fee_;
        noReturn = noReturn_;
    }

    function approve(address spender, uint256 value) external returns (bool) {
        allowance[msg.sender][spender] = value;
        return true;
    }

    function transfer(address to, uint256 value) external returns (bool) {
        balanceOf[msg.sender] -= value;
        balanceOf[to] += value;
        return true;
    }

    function transferFrom(address from, address to, uint256 value) external returns (bool) {
        allowance[from][msg.sender] -= value;
        balanceOf[from] -= value;
        balanceOf[to] += fee ? value - 1 : value;
        if (noReturn) assembly { return(0, 0) }
        return !refuse;
    }
}

contract RecoveryProxyMock {
    function deliver(address target, address reactive_, bytes memory payload) external {
        // Model the callback proxy's injected Reactive sender field.
        assembly { mstore(add(payload, 36), reactive_) }
        (bool ok, bytes memory data) = target.call(payload);
        if (!ok) assembly { revert(add(data, 32), mload(data)) }
    }
}

contract RecoverySystemMock {
    mapping(bytes32 => bool) public subscriptions;
    uint256 public requests;
    bytes public payload;
    address public recipient;
    bool public cleanupUnavailable;
    bool public requestUnavailable;

    function setUnavailable(bool cleanup_, bool request_) external {
        cleanupUnavailable = cleanup_;
        requestUnavailable = request_;
    }

    function subscribe(uint256 c, address a, uint256 t0, uint256 t1, uint256 t2, uint256 t3) external {
        bytes32 key = keccak256(abi.encode(msg.sender, c, a, t0, t1, t2, t3));
        require(!subscriptions[key], "duplicate subscription");
        subscriptions[key] = true;
    }

    function unsubscribe(uint256 c, address a, uint256 t0, uint256 t1, uint256 t2, uint256 t3) external {
        require(!cleanupUnavailable, "system cleanup unavailable");
        bytes32 key = keccak256(abi.encode(msg.sender, c, a, t0, t1, t2, t3));
        require(subscriptions[key], "missing subscription");
        subscriptions[key] = false;
    }

    function requestCallbackV_1_0(ISystemContract.CallbackConfiguration_V_1_0 calldata config) external {
        require(
            !requestUnavailable && config.chainId == 11155111 && config.recipient != address(0), "request unavailable"
        );
        require(config.gasLimit == 1_500_000, "unexpected gas");
        requests++;
        payload = config.payload;
        recipient = config.recipient;
    }
}

contract AllowanceGuardianTest {
    VmRecovery private constant vm = VmRecovery(address(uint160(uint256(keccak256("hevm cheat code")))));
    address private constant SYSTEM = 0x8888888888888888888888888888888888888888;
    address private constant WATCHED = address(0xA11CE);
    address private constant COLD = address(0xC01D);
    address private constant KNOWN = address(0xB0B);
    address private constant UNKNOWN = address(0xD00D);
    uint256 private constant TRANSFER = uint256(keccak256("Transfer(address,address,uint256)"));
    uint256 private constant APPROVAL = uint256(keccak256("Approval(address,address,uint256)"));
    RecoveryTokenMock private token;
    RecoveryProxyMock private proxy;
    AllowanceGuardianReactive private reactive_;
    AllowanceGuardian private guardian;
    RecoveryPolicy.Config private policy;
    bytes32 private policyDigest;

    function setUp() public {
        vm.warp(1000);
        vm.roll(100);
        token = new RecoveryTokenMock();
        proxy = new RecoveryProxyMock();
        address[] memory known = new address[](1);
        known[0] = KNOWN;
        policy = RecoveryPolicy.Config(
            address(token), WATCHED, COLD, 1 ether, 2 ether, 100 ether, 1000 + 2 days, true, known, known
        );
        vm.chainId(5318007);
        vm.etch(SYSTEM, address(new RecoverySystemMock()).code);
        reactive_ = new AllowanceGuardianReactive(policy);
        vm.chainId(11155111);
        guardian = new AllowanceGuardian(IPayable(payable(address(proxy))), address(reactive_), policy);
        policyDigest = guardian.policyHash();
        token.mint(WATCHED, 20 ether);
        vm.prank(WATCHED);
        token.approve(address(guardian), 100 ether);
        vm.prank(WATCHED);
        guardian.arm();
        vm.chainId(5318007);
        reactive_.bindGuardian(address(guardian));
        reactive_.start(10);
        vm.chainId(11155111);
        vm.roll(101);
    }

    function logRecord(uint256 topic, address other, uint256 value, uint256 txHash)
        private
        view
        returns (IReactive.LogRecord memory l)
    {
        l.chainId = 11155111;
        l.contractAddress = address(token);
        l.topic0 = topic;
        l.topic1 = uint256(uint160(WATCHED));
        l.topic2 = uint256(uint160(other));
        l.opCode = 3;
        l.blockNumber = block.number;
        l.txHash = txHash;
        l.logIndex = 1;
        l.data = abi.encode(value);
    }

    function react(IReactive.LogRecord memory l) private {
        vm.chainId(5318007);
        vm.prank(SYSTEM);
        reactive_.react(l);
        vm.chainId(11155111);
    }

    function deliver() private {
        proxy.deliver(address(guardian), address(reactive_), RecoverySystemMock(SYSTEM).payload());
    }

    function riskyTransfer(uint256 txHash) private {
        vm.prank(WATCHED);
        token.transfer(UNKNOWN, 2 ether);
        react(logRecord(TRANSFER, UNKNOWN, 2 ether, txHash));
    }

    function riskId(uint256 txHash) private view returns (bytes32) {
        return RecoveryPolicy.eventId(policyDigest, txHash, 1);
    }

    function testSourceEventReactiveCallbackRecoversRemainingApprovedTokens() public {
        require(guardian.policyHash() == reactive_.policyHash());
        vm.prank(WATCHED);
        token.transfer(KNOWN, 1 ether);
        react(logRecord(TRANSFER, KNOWN, 1 ether, 1));
        require(RecoverySystemMock(SYSTEM).requests() == 0);
        riskyTransfer(2);
        require(
            RecoverySystemMock(SYSTEM).requests() == 1 && RecoverySystemMock(SYSTEM).recipient() == address(guardian)
        );
        require(token.balanceOf(address(guardian)) == 0); // Funds never need to be deposited in a vault.
        deliver();
        require(token.balanceOf(WATCHED) == 0 && token.balanceOf(COLD) == 17 ether);
        require(guardian.protectedAmount() == 17 ether && guardian.recovered() && !guardian.armed());
    }

    function testCallbackAuthenticationAndReplayProtection() public {
        riskyTransfer(3);
        bytes memory payload = RecoverySystemMock(SYSTEM).payload();
        vm.expectRevert();
        proxy.deliver(address(guardian), address(0xBAD), payload);
        require(!guardian.accepted(riskId(3)) && token.balanceOf(COLD) == 0);
        vm.expectRevert();
        guardian.recover(address(reactive_), policyDigest, 101, 3, 1, TRANSFER, UNKNOWN, 2 ether);
        deliver();
        token.mint(WATCHED, 3 ether);
        deliver();
        require(token.balanceOf(WATCHED) == 3 ether && token.balanceOf(COLD) == 18 ether);
    }

    function testRevokedAllowanceBlocksRecoveryAndOwnerMayRetryAcceptedRisk() public {
        riskyTransfer(4);
        vm.prank(WATCHED);
        token.approve(address(guardian), 0);
        deliver();
        require(!guardian.recovered() && guardian.armed() && guardian.accepted(riskId(4)));
        require(token.balanceOf(COLD) == 0);
        vm.prank(WATCHED);
        token.approve(address(guardian), 5 ether);
        vm.prank(WATCHED);
        guardian.retry(riskId(4));
        require(token.balanceOf(COLD) == 5 ether && token.balanceOf(WATCHED) == 13 ether);
        require(guardian.protectedAmount() == 5 ether && !guardian.armed());
    }

    function testFinitePolicyCapStillEnforcedIfOwnerLaterApprovesMore() public {
        // A separate, smaller-cap deployment for this owner/asset/destination.
        RecoveryPolicy.Config memory smaller = policy;
        smaller.maxRecovery = 3 ether;
        AllowanceGuardian small = new AllowanceGuardian(IPayable(payable(address(proxy))), address(reactive_), smaller);
        vm.prank(WATCHED);
        token.approve(address(small), 3 ether);
        vm.prank(WATCHED);
        small.arm();
        vm.roll(102);
        vm.prank(WATCHED);
        token.approve(address(small), 100 ether);
        proxy.deliver(
            address(small),
            address(reactive_),
            abi.encodeWithSelector(
                small.recover.selector, address(0), small.policyHash(), 102, 5, 1, TRANSFER, UNKNOWN, 2 ether
            )
        );
        require(
            small.protectedAmount() == 3 ether && token.balanceOf(WATCHED) == 17 ether
                && token.balanceOf(COLD) == 3 ether
        );
    }

    function testOrdinaryApprovedSpenderAndGuardianApprovalDoNotTrigger() public {
        react(logRecord(APPROVAL, address(guardian), 100 ether, 6));
        react(logRecord(APPROVAL, KNOWN, 1 ether, 7));
        react(logRecord(APPROVAL, UNKNOWN, 0, 8));
        require(RecoverySystemMock(SYSTEM).requests() == 0);
        vm.prank(WATCHED);
        token.approve(UNKNOWN, 1 ether);
        react(logRecord(APPROVAL, UNKNOWN, 1 ether, 9));
        deliver();
        require(guardian.recovered() && token.balanceOf(COLD) == 20 ether);
    }

    function testHistoryBeforeArmingExpiryAndCancellationCannotMoveAssets() public {
        IReactive.LogRecord memory l = logRecord(TRANSFER, UNKNOWN, 2 ether, 10);
        l.blockNumber = 100;
        react(l);
        deliver();
        require(!guardian.recovered() && token.balanceOf(COLD) == 0);
        riskyTransfer(11);
        vm.warp(policy.expiresAt);
        deliver();
        require(!guardian.recovered());
    }

    function testOwnerDisarmPreventsPreviouslyRequestedCallback() public {
        riskyTransfer(12);
        vm.prank(WATCHED);
        guardian.disarm();
        deliver();
        require(guardian.cancelled() && !guardian.recovered() && token.balanceOf(COLD) == 0);
    }

    function testRefusedOrFeeTransferRollsBackBalancesAndAllowance() public {
        riskyTransfer(13);
        token.setBehavior(true, false, false);
        deliver();
        require(token.balanceOf(WATCHED) == 18 ether && token.balanceOf(COLD) == 0);
        require(token.allowance(WATCHED, address(guardian)) == 100 ether && guardian.armed());
        token.setBehavior(false, true, false);
        vm.prank(WATCHED);
        guardian.retry(riskId(13));
        require(token.balanceOf(WATCHED) == 18 ether && token.balanceOf(COLD) == 0);
        token.setBehavior(false, false, false);
        vm.prank(WATCHED);
        guardian.retry(riskId(13));
        require(token.balanceOf(WATCHED) == 0 && token.balanceOf(COLD) == 18 ether);
    }

    function testStandardTokenWithoutBooleanReturnIsSupported() public {
        riskyTransfer(14);
        token.setBehavior(false, false, true);
        deliver();
        require(guardian.recovered() && token.balanceOf(COLD) == 18 ether);
    }

    function testOnlyOwnerCanActivateBoundedPermissionAndOnlySystemCanReact() public {
        vm.expectRevert();
        guardian.disarm();
        vm.prank(UNKNOWN);
        vm.expectRevert();
        guardian.retry(riskId(1));
        IReactive.LogRecord memory l = logRecord(TRANSFER, UNKNOWN, 2 ether, 15);
        vm.chainId(5318007);
        vm.expectRevert();
        reactive_.react(l);
        vm.chainId(11155111);
        AllowanceGuardian other = new AllowanceGuardian(IPayable(payable(address(proxy))), address(reactive_), policy);
        vm.expectRevert();
        other.arm();
        vm.prank(WATCHED);
        token.approve(address(other), type(uint256).max);
        vm.prank(WATCHED);
        vm.expectRevert();
        other.arm();
        vm.prank(WATCHED);
        token.approve(address(other), 100 ether);
        vm.prank(WATCHED);
        other.arm();
        require(other.armed());
    }

    function testCleanupFailurePreservesRequestAndBoundedRequestRetries() public {
        vm.chainId(5318007);
        reactive_.pause();
        reactive_.start(1);
        RecoverySystemMock(SYSTEM).setUnavailable(true, false);
        vm.chainId(11155111);
        riskyTransfer(16);
        deliver();
        require(guardian.recovered() && !reactive_.active() && reactive_.cleanupPending());
        vm.chainId(5318007);
        RecoverySystemMock(SYSTEM).setUnavailable(false, false);
        reactive_.pause();
        require(!reactive_.cleanupPending());
    }

    function testRequestFailureRecordsRiskForLimitedOwnerRetry() public {
        RecoverySystemMock(SYSTEM).setUnavailable(false, true);
        riskyTransfer(17);
        require(RecoverySystemMock(SYSTEM).requests() == 0);
        require(reactive_.callbackAttempts(riskId(17)) == 1);
        vm.chainId(5318007);
        RecoverySystemMock(SYSTEM).setUnavailable(false, false);
        reactive_.retryCallback(riskId(17));
        reactive_.retryCallback(riskId(17));
        vm.expectRevert();
        reactive_.retryCallback(riskId(17));
        vm.chainId(11155111);
        deliver();
        require(guardian.recovered());
    }
}
