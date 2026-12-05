// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import {GuardedWalletRiskObserver} from "../src/GuardedWalletRiskObserver.sol";
import {GuardedTestVault} from "../src/GuardedTestVault.sol";
import {IReactive} from "@reactive/src/interfaces/IReactive.sol";

interface VmHold {
    function chainId(uint256) external;
    function etch(address, bytes calldata) external;
    function prank(address) external;
    function deal(address, uint256) external;
    function expectRevert() external;
}

contract HoldSystemMock {
    function subscribe(uint256, address, uint256, uint256, uint256, uint256) external {}
    bool private failCleanup;

    function setCleanupUnavailable(bool value) external {
        failCleanup = value;
    }

    function unsubscribe(uint256, address, uint256, uint256, uint256, uint256) external view {
        require(!failCleanup, "cleanup unavailable");
    }
}

contract GuardedWalletRiskObserverTest {
    VmHold private constant vm = VmHold(address(uint160(uint256(keccak256("hevm cheat code")))));
    address private constant SYSTEM = 0x8888888888888888888888888888888888888888;
    address private constant TOKEN = address(0x1234);
    address private constant WATCHED = address(0xCAFE);
    address private constant KNOWN = address(0xB0B);
    GuardedWalletRiskObserver private observer;
    GuardedTestVault private vault;

    receive() external payable {}

    function setUp() public {
        vm.chainId(5318007);
        vm.etch(SYSTEM, address(new HoldSystemMock()).code);
        address[] memory known = new address[](1);
        known[0] = KNOWN;
        observer = new GuardedWalletRiskObserver(11155111, TOKEN, WATCHED, 1 ether, 1 ether, true, known, known);
        vault = observer.testVault();
        vm.deal(address(this), 3 ether);
        vault.deposit{value: 1 ether}();
        observer.start(5);
    }

    function record(uint256 topic, uint256 amount, address counterparty, uint256 txHash) private {
        IReactive.LogRecord memory log;
        log.chainId = 11155111;
        log.contractAddress = TOKEN;
        log.topic0 = topic;
        log.topic1 = uint256(uint160(WATCHED));
        log.topic2 = uint256(uint160(counterparty));
        log.data = abi.encode(amount);
        log.opCode = 3;
        log.txHash = txHash;
        log.logIndex = 1;
        vm.prank(SYSTEM);
        observer.react(log);
    }

    function testNormalObservationLeavesVaultAvailable() public {
        record(observer.TRANSFER_TOPIC(), 2 ether, KNOWN, 1);
        require(!observer.vaultLocked());
        vault.withdraw(0.25 ether);
        require(address(vault).balance == 0.75 ether);
    }

    function testHighObservationAutomaticallyHoldsSeparateVault() public {
        record(observer.TRANSFER_TOPIC(), 2 ether, address(0xABCD), 2);
        require(observer.vaultLocked() && address(vault).balance == 1 ether);
        vm.expectRevert();
        vault.withdraw(0.1 ether);
        observer.releaseVaultHold();
        require(!observer.vaultLocked());
        vault.withdraw(0.1 ether);
        require(address(vault).balance == 0.9 ether);
    }

    function testHighApprovalAppliesHoldWhileZeroApprovalDoesNot() public {
        record(observer.APPROVAL_TOPIC(), 0, address(0xABCD), 3);
        require(!observer.vaultLocked());
        record(observer.APPROVAL_TOPIC(), 2 ether, KNOWN, 4);
        require(observer.vaultLocked() && address(vault).balance == 1 ether);
    }

    function testHoldPersistsAfterObservationPauseAndRestart() public {
        record(observer.TRANSFER_TOPIC(), 2 ether, address(0xABCD), 5);
        observer.pause();
        require(observer.vaultLocked() && !observer.active());
        observer.start(2);
        require(observer.vaultLocked() && observer.active());
        observer.releaseVaultHold();
        require(!observer.vaultLocked() && observer.active());
    }

    function testSeparateOwnerAndLasnaOnlyDeployment() public {
        address[] memory empty = new address[](0);
        vm.expectRevert();
        new GuardedWalletRiskObserver(11155111, TOKEN, address(this), 1 ether, 1 ether, false, empty, empty);
        vm.chainId(11155111);
        vm.expectRevert();
        new GuardedWalletRiskObserver(11155111, TOKEN, WATCHED, 1 ether, 1 ether, false, empty, empty);
    }

    function testHoldRemainsIfSubscriptionCleanupTemporarilyUnavailable() public {
        observer.pause();
        observer.start(1);
        HoldSystemMock(SYSTEM).setCleanupUnavailable(true);
        record(observer.TRANSFER_TOPIC(), 2 ether, address(0xABCD), 7);
        require(observer.vaultLocked() && !observer.active() && observer.cleanupPending());
        require(address(vault).balance == 1 ether);
        // Restart is not allowed until system cleanup recovers.
        vm.expectRevert();
        observer.start(1);
        HoldSystemMock(SYSTEM).setCleanupUnavailable(false);
        observer.pause();
        require(!observer.cleanupPending() && observer.vaultLocked());
        observer.start(1);
        require(observer.active() && observer.vaultLocked());
    }
}
