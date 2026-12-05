// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {ApprovalRiskObserver} from "../src/ApprovalRiskObserver.sol";
import {IReactive} from "@reactive/src/interfaces/IReactive.sol";
import {SystemMock, TokenMock, VmGuardian} from "./helpers/GuardianMocks.sol";

contract ApprovalRiskObserverTest {
    VmGuardian constant vm = VmGuardian(address(uint160(uint256(keccak256("hevm cheat code")))));
    address constant SYSTEM = 0x8888888888888888888888888888888888888888;
    address constant WATCHED = address(0xA11CE);
    address constant TRUSTED = address(0xB0B);
    address constant OTHER = address(0xCAFE);
    TokenMock token;
    ApprovalRiskObserver observer;
    event ApprovalObserved(
        bytes32 indexed id,
        address indexed spender,
        ApprovalRiskObserver.Risk risk,
        uint256 amount,
        uint256 sourceTxHash,
        uint256 logIndex
    );

    function setUp() public {
        vm.etch(SYSTEM, address(new SystemMock()).code);
        token = new TokenMock();
        observer = new ApprovalRiskObserver(11155111, address(token), WATCHED, TRUSTED, 10 ether);
        observer.start(4);
    }

    function record(address spender, uint256 amount, uint256 id) private view returns (IReactive.LogRecord memory l) {
        l.chainId = 11155111;
        l.contractAddress = address(token);
        l.topic0 = uint256(keccak256("Approval(address,address,uint256)"));
        l.topic1 = uint256(uint160(WATCHED));
        l.topic2 = uint256(uint160(spender));
        l.data = abi.encode(amount);
        l.opCode = 3;
        l.txHash = id;
        l.logIndex = 2;
    }

    function observe(address spender, uint256 amount, uint256 id) private {
        IReactive.LogRecord memory l = record(spender, amount, id);
        vm.prank(SYSTEM);
        observer.react(l);
    }

    function testExpectedReviewHighAndZeroAllowance() public {
        observe(TRUSTED, 10 ether, 1);
        observe(OTHER, 1 ether, 2);
        observe(TRUSTED, 11 ether, 3);
        observe(OTHER, 0, 4);
        require(observer.count(ApprovalRiskObserver.Risk.Expected) == 1);
        require(observer.count(ApprovalRiskObserver.Risk.Review) == 1);
        require(observer.count(ApprovalRiskObserver.Risk.High) == 1);
        require(observer.count(ApprovalRiskObserver.Risk.ZeroAllowance) == 1);
        require(observer.remaining() == 0 && SystemMock(SYSTEM).unsubscriptions() == 1);
        require(SystemMock(SYSTEM).requests() == 0);
    }

    function testDuplicateObservationCountsOnce() public {
        observe(OTHER, 5 ether, 1);
        observe(OTHER, 5 ether, 1);
        require(observer.count(ApprovalRiskObserver.Risk.Review) == 1 && observer.remaining() == 3);
    }

    function testUnrelatedWalletIgnored() public {
        IReactive.LogRecord memory l = record(TRUSTED, 1 ether, 1);
        l.topic1 = uint256(uint160(OTHER));
        vm.prank(SYSTEM);
        observer.react(l);
        require(observer.remaining() == 4 && observer.count(ApprovalRiskObserver.Risk.Expected) == 0);
    }

    function testPauseStopsObservations() public {
        observer.pause();
        observe(TRUSTED, 1 ether, 1);
        require(observer.remaining() == 0 && SystemMock(SYSTEM).unsubscriptions() == 1);
        require(observer.count(ApprovalRiskObserver.Risk.Expected) == 0);
    }

    function testUnlimitedApprovalIsHighRisk() public {
        observe(TRUSTED, type(uint256).max, 1);
        require(observer.count(ApprovalRiskObserver.Risk.High) == 1);
        require(SystemMock(SYSTEM).requests() == 0);
    }

    function testNonSystemCannotRecordAnApproval() public {
        vm.expectRevert();
        observer.react(record(TRUSTED, 1 ether, 1));
        require(observer.remaining() == 4 && observer.count(ApprovalRiskObserver.Risk.Expected) == 0);
    }

    function testMalformedObservationPreservesQuota() public {
        IReactive.LogRecord memory l = record(TRUSTED, 1 ether, 1);
        l.data = hex"01";
        vm.prank(SYSTEM);
        observer.react(l);
        require(observer.remaining() == 4);
    }

    function testWrongChainAndTokenAreIgnored() public {
        IReactive.LogRecord memory l = record(TRUSTED, 1 ether, 1);
        l.chainId = 1;
        vm.prank(SYSTEM);
        observer.react(l);
        l = record(TRUSTED, 1 ether, 2);
        l.contractAddress = address(OTHER);
        vm.prank(SYSTEM);
        observer.react(l);
        require(observer.remaining() == 4 && observer.count(ApprovalRiskObserver.Risk.Expected) == 0);
    }

    function testObservationIncludesSourceReference() public {
        bytes32 id = keccak256(abi.encode(uint256(11155111), uint256(7), uint256(2)));
        vm.expectEmit(true, true, false, true, address(observer));
        emit ApprovalObserved(id, TRUSTED, ApprovalRiskObserver.Risk.Expected, 1 ether, 7, 2);
        observe(TRUSTED, 1 ether, 7);
    }
}
