// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;
import {WalletGuardianReactive} from "../src/WalletGuardianReactive.sol";
import {GuardianVault} from "../src/GuardianVault.sol";
import {IReactive} from "@reactive/src/interfaces/IReactive.sol";
import {ISystemContract} from "@reactive/src/interfaces/ISystemContract.sol";
import {IPayable} from "@reactive/src/interfaces/IPayable.sol";

interface VmGuardian {
    function etch(address who, bytes calldata code) external;
    function prank(address who) external;
    function expectRevert() external;
}

contract SystemMock {
    bytes32 public filter;
    uint256 public unsubscriptions;
    uint256 public requests;
    uint64 public requestedGas;
    bytes public payload;

    function subscribe(uint256 c, address a, uint256 t0, uint256 t1, uint256 t2, uint256 t3) external {
        require(filter == 0, "already subscribed");
        filter = keccak256(abi.encode(c, a, t0, t1, t2, t3));
    }

    function unsubscribe(uint256 c, address a, uint256 t0, uint256 t1, uint256 t2, uint256 t3) external {
        require(filter == keccak256(abi.encode(c, a, t0, t1, t2, t3)), "wrong filter");
        filter = 0;
        unsubscriptions++;
    }

    function requestCallbackV_1_0(ISystemContract.CallbackConfiguration_V_1_0 calldata config) external {
        require(config.chainId == 11155111 && config.recipient != address(0));
        requests++;
        requestedGas = config.gasLimit;
        payload = config.payload;
    }
}

contract TokenMock {
    mapping(address => uint256) public balanceOf;
    bool public refuse;

    function mint(address a, uint256 v) external {
        balanceOf[a] += v;
    }

    function setRefuse(bool value) external {
        refuse = value;
    }

    function transfer(address to, uint256 v) external returns (bool) {
        require(balanceOf[msg.sender] >= v);
        balanceOf[msg.sender] -= v;
        balanceOf[to] += v;
        return !refuse;
    }
}

contract GuardianTest {
    VmGuardian constant vm = VmGuardian(address(uint160(uint256(keccak256("hevm cheat code")))));
    address constant SYSTEM = 0x8888888888888888888888888888888888888888;
    address constant PROXY = address(0x1234);
    address constant WATCHED = address(0xA11CE);
    address constant TRUSTED = address(0xB0B);
    address constant SAFE = address(0xCAFE);
    TokenMock token;
    WalletGuardianReactive reactive_;
    GuardianVault vault;

    function setUp() public {
        vm.etch(SYSTEM, address(new SystemMock()).code);
        token = new TokenMock();
        reactive_ = new WalletGuardianReactive(address(token), WATCHED, TRUSTED);
        vault = new GuardianVault(IPayable(payable(PROXY)), address(reactive_), address(token), SAFE, 10 ether);
        reactive_.configureAndStart(address(vault), 3);
    }

    function record(address to, uint256 txHash) private view returns (IReactive.LogRecord memory l) {
        l.chainId = 11155111;
        l.contractAddress = address(token);
        l.topic0 = uint256(keccak256("Transfer(address,address,uint256)"));
        l.topic1 = uint256(uint160(WATCHED));
        l.topic2 = uint256(uint160(to));
        l.data = abi.encode(uint256(1 ether));
        l.opCode = 3;
        l.txHash = txHash;
        l.logIndex = 2;
    }

    function reactTo(address to, uint256 txHash) private {
        IReactive.LogRecord memory l = record(to, txHash);
        vm.prank(SYSTEM);
        reactive_.react(l);
    }

    function callback(uint256 txHash) private {
        vm.prank(PROXY);
        vault.protect(address(reactive_), 11155111, txHash, 2, address(0xDEAD), 1 ether);
    }

    function testEndToEndPayloadAndProtection() public {
        token.mint(address(vault), 20 ether);
        reactTo(address(0xDEAD), 7);
        require(SystemMock(SYSTEM).requestedGas() == 2_000_000);
        bytes memory p = SystemMock(SYSTEM).payload();
        require(
            keccak256(p)
                == keccak256(
                    abi.encodeWithSignature(
                        "protect(address,uint256,uint256,uint256,address,uint256)",
                        address(0),
                        11155111,
                        7,
                        2,
                        address(0xDEAD),
                        1 ether
                    )
                )
        );
        callback(7);
        require(vault.alertCount() == 1 && token.balanceOf(SAFE) == 10 ether);
        require(!vault.armed() && vault.protectedAmount() == 10 ether);
        require(token.balanceOf(address(vault)) == 10 ether);
    }

    function testTrustedAndSelfDoNotRequestCallbacksButConsumeQuota() public {
        reactTo(TRUSTED, 1);
        reactTo(WATCHED, 2);
        require(SystemMock(SYSTEM).requests() == 0 && reactive_.remaining() == 1);
    }

    function testZeroAmountDoesNotConsumeQuotaOrBlockLaterTransfer() public {
        for (uint256 i = 1; i <= 3; i++) {
            IReactive.LogRecord memory l = record(address(0xDEAD), i);
            l.data = abi.encode(uint256(0));
            vm.prank(SYSTEM);
            reactive_.react(l);
        }
        require(reactive_.remaining() == 3);
        require(SystemMock(SYSTEM).unsubscriptions() == 0 && SystemMock(SYSTEM).requests() == 0);

        reactTo(address(0xDEAD), 4);
        require(reactive_.remaining() == 2 && SystemMock(SYSTEM).requests() == 1);
    }

    function testDuplicateAndSameTransactionDifferentLog() public {
        reactTo(address(0xDEAD), 1);
        reactTo(address(0xDEAD), 1);
        require(SystemMock(SYSTEM).requests() == 1 && reactive_.remaining() == 2);
        IReactive.LogRecord memory l = record(address(0xDEAD), 1);
        l.logIndex = 3;
        vm.prank(SYSTEM);
        reactive_.react(l);
        require(SystemMock(SYSTEM).requests() == 2);
    }

    function testQuotaUnsubscribesAndPauseIsOwnerOnly() public {
        reactTo(TRUSTED, 1);
        reactTo(TRUSTED, 2);
        reactTo(TRUSTED, 3);
        require(reactive_.remaining() == 0 && SystemMock(SYSTEM).unsubscriptions() == 1);
        reactTo(address(0xDEAD), 4);
        require(SystemMock(SYSTEM).requests() == 0);
        vm.prank(address(99));
        vm.expectRevert();
        reactive_.pause();
    }

    function testUnrelatedAndMalformedLogsIgnored() public {
        IReactive.LogRecord memory l = record(address(0xDEAD), 1);
        l.contractAddress = address(9);
        vm.prank(SYSTEM);
        reactive_.react(l);
        l = record(address(0xDEAD), 2);
        l.chainId = 1;
        vm.prank(SYSTEM);
        reactive_.react(l);
        l = record(address(0xDEAD), 3);
        l.topic1 = uint256(uint160(TRUSTED));
        vm.prank(SYSTEM);
        reactive_.react(l);
        l = record(address(0xDEAD), 1);
        l.data = hex"01";
        vm.prank(SYSTEM);
        reactive_.react(l);
        require(reactive_.remaining() == 3 && SystemMock(SYSTEM).requests() == 0);
    }

    function testRejectsForgedReactAndCallbacks() public {
        vm.expectRevert();
        reactive_.react(record(address(0xDEAD), 1));
        vm.expectRevert();
        vault.protect(address(reactive_), 11155111, 1, 2, address(9), 1);
        vm.prank(PROXY);
        vm.expectRevert();
        vault.protect(address(9), 11155111, 1, 2, address(9), 1);
        vm.expectRevert();
        vault.executeTransfer(1);
    }

    function testEmptyVaultRecordsAlertThenOwnerRetries() public {
        callback(7);
        require(vault.alertCount() == 1 && vault.armed());
        token.mint(address(vault), 5 ether);
        bytes32 id = keccak256(abi.encode(uint256(11155111), uint256(7), uint256(2)));
        vm.prank(address(99));
        vm.expectRevert();
        vault.retry(id);
        vault.retry(id);
        require(token.balanceOf(SAFE) == 5 ether && !vault.armed());
        callback(7);
        require(vault.alertCount() == 1);
    }

    function testFalseReturningTransferRollsBackWithoutErasingAlert() public {
        token.mint(address(vault), 10 ether);
        token.setRefuse(true);
        callback(7);
        require(vault.alertCount() == 1 && vault.armed());
        require(token.balanceOf(SAFE) == 0 && token.balanceOf(address(vault)) == 10 ether);
    }

    function testGasLimitOwnerAndBounds() public {
        vm.prank(address(99));
        vm.expectRevert();
        reactive_.setCallbackGasLimit(2_500_000);
        vm.expectRevert();
        reactive_.setCallbackGasLimit(500_000);
        vm.expectRevert();
        reactive_.setCallbackGasLimit(3_000_001);
        reactive_.setCallbackGasLimit(2_500_000);
        reactTo(address(0xDEAD), 1);
        require(SystemMock(SYSTEM).requestedGas() == 2_500_000);
    }

    function testOwnerCanRecoverOnlyToFixedSafe() public {
        token.mint(address(vault), 20 ether);
        vm.prank(address(99));
        vm.expectRevert();
        vault.recoverToSafe();
        vault.recoverToSafe();
        require(token.balanceOf(SAFE) == 10 ether && !vault.armed());
        require(vault.alertCount() == 0 && vault.protectedAmount() == 0);
    }

    function testRecoveryFailureRollsBackPauseAndTransfer() public {
        token.mint(address(vault), 10 ether);
        token.setRefuse(true);
        vm.expectRevert();
        vault.recoverToSafe();
        require(token.balanceOf(address(vault)) == 10 ether && vault.armed());
    }

    function testSuccessfulProtectionCannotDrainNewFunds() public {
        token.mint(address(vault), 10 ether);
        callback(7);
        token.mint(address(vault), 10 ether);
        callback(7);
        require(vault.alertCount() == 1 && vault.protectedAmount() == 10 ether);
        callback(8);
        require(token.balanceOf(SAFE) == 10 ether && token.balanceOf(address(vault)) == 10 ether);
        require(vault.alertCount() == 2 && vault.protectedAmount() == 10 ether && !vault.armed());
    }

    function testProtectionBelowCapStillStopsAfterOneSuccess() public {
        token.mint(address(vault), 4 ether);
        callback(7);
        require(vault.protectedAmount() == 4 ether && !vault.armed());
        token.mint(address(vault), 10 ether);
        callback(8);
        require(vault.protectedAmount() == 4 ether && token.balanceOf(SAFE) == 4 ether);
        require(token.balanceOf(address(vault)) == 10 ether);
    }

    function testOwnerCanPauseProtectionBeforeCallback() public {
        token.mint(address(vault), 10 ether);
        vm.prank(address(99));
        vm.expectRevert();
        vault.pauseProtection();
        require(vault.armed());

        vault.pauseProtection();
        callback(7);
        require(!vault.armed() && vault.alertCount() == 1 && vault.protectedAmount() == 0);
        require(token.balanceOf(address(vault)) == 10 ether && token.balanceOf(SAFE) == 0);
    }
}
