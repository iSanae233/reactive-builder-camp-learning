// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {AllowanceGuardianReactiveV2} from "../src/AllowanceGuardianReactiveV2.sol";
import {RecoveryPolicy} from "../src/RecoveryPolicy.sol";
import {IReactive} from "@reactive/src/interfaces/IReactive.sol";
import {VmRecovery, RecoverySystemMock} from "./AllowanceGuardian.t.sol";

contract AllowanceGuardianBudgetTest {
    VmRecovery constant vm = VmRecovery(address(uint160(uint256(keccak256("hevm cheat code")))));
    address constant SYSTEM = 0x8888888888888888888888888888888888888888;
    AllowanceGuardianReactiveV2 engine;

    function setUp() public {
        vm.chainId(5318007);
        vm.etch(SYSTEM, address(new RecoverySystemMock()).code);
        address[] memory known = new address[](1);
        known[0] = address(9);
        RecoveryPolicy.Config memory c = RecoveryPolicy.Config(
            address(2),
            address(this),
            address(3),
            1 ether,
            1 ether,
            5 ether,
            block.timestamp + 1 days,
            true,
            known,
            new address[](0)
        );
        engine = new AllowanceGuardianReactiveV2(c);
        engine.bindGuardian(address(4));
        engine.startWithBudget(2, 4);
    }

    function event_(address to, uint256 value, uint256 hash) private {
        IReactive.LogRecord memory l;
        l.chainId = 11155111;
        l.contractAddress = address(2);
        l.topic0 = uint256(keccak256("Transfer(address,address,uint256)"));
        l.topic1 = uint256(uint160(address(this)));
        l.topic2 = uint256(uint160(to));
        l.opCode = 3;
        l.data = abi.encode(value);
        l.txHash = hash;
        l.logIndex = 1;
        l.blockNumber = 10;
        vm.prank(SYSTEM);
        engine.react(l);
    }

    function testNormalEventsPreserveRiskBudgetButSpendTotalBudget() public {
        event_(address(9), 2 ether, 1);
        event_(address(8), 1 ether, 2);
        require(
            engine.remaining() == 2 && engine.eventsRemaining() == 2 && engine.active(), "normal exhausted risk quota"
        );
        event_(address(8), 2 ether, 3);
        require(engine.remaining() == 1 && engine.eventsRemaining() == 1, "risk must use both budgets");
        require(RecoverySystemMock(SYSTEM).requests() == 1, "one callback expected");
    }

    function testTotalCeilingStopsEvenWithoutRisk() public {
        for (uint256 i = 1; i <= 4; i++) {
            event_(address(9), 1 ether, i);
        }
        require(
            !engine.active() && engine.remaining() == 2 && engine.eventsRemaining() == 0 && !engine.cleanupPending(),
            "total ceiling not cleaned"
        );
        event_(address(8), 2 ether, 5);
        require(RecoverySystemMock(SYSTEM).requests() == 0, "inactive engine acted");
    }

    function testZeroEventsSpendTotalBudgetWhileDuplicatesAndRiskQuotaArePreserved() public {
        event_(address(9), 0, 1);
        require(
            engine.eventsRemaining() == 3 && engine.remaining() == 2, "zero delivery must consume only total budget"
        );
        event_(address(9), 1 ether, 2);
        event_(address(9), 1 ether, 2);
        require(engine.eventsRemaining() == 2 && engine.remaining() == 2, "duplicate counted");
    }

    function testRiskLimitCleanupFailureDoesNotUndoCallback() public {
        RecoverySystemMock(SYSTEM).setUnavailable(true, false);
        event_(address(8), 2 ether, 1);
        event_(address(8), 2 ether, 2);
        require(!engine.active() && engine.remaining() == 0 && engine.cleanupPending(), "risk limit not enforced");
        require(RecoverySystemMock(SYSTEM).requests() == 2, "callback undone");
    }

    function testZeroDeliveryCeilingStopsAndCleansSubscriptions() public {
        for (uint256 i = 1; i <= 4; ++i) {
            event_(address(8), 0, i);
        }
        require(
            !engine.active() && engine.eventsRemaining() == 0 && engine.remaining() == 2,
            "zero deliveries bypassed ceiling"
        );
        require(
            !engine.cleanupPending() && RecoverySystemMock(SYSTEM).requests() == 0,
            "zero delivery triggered recovery or cleanup failed"
        );
    }

    function testOwnerAndBudgetBounds() public {
        engine.pause();
        vm.expectRevert();
        engine.startWithBudget(2, 1);
        vm.expectRevert();
        engine.startWithBudget(1, 1001);
        vm.prank(address(7));
        vm.expectRevert();
        engine.startWithBudget(1, 10);
    }
}
