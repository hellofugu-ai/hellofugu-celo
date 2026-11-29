// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {ERC1967Proxy} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {PausableUpgradeable} from "@openzeppelin/contracts-upgradeable/utils/PausableUpgradeable.sol";
import {Credits} from "../src/Credits.sol";
import {MockStablecoin} from "./mocks/MockStablecoin.sol";

contract CreditsTest is Test {
    Credits credits;
    MockStablecoin usdt; // 6 decimals, like USD₮ on Celo
    MockStablecoin usd18; // 18 decimals
    address admin = makeAddr("admin");
    address biller = makeAddr("biller");
    address treasury = makeAddr("treasury");
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");

    uint256 constant DEFAULT_CAP = 20e6; // $20/day
    uint256 constant MAX_CHARGE = 2e6; // $2 per call

    function setUp() public {
        Credits impl = new Credits();
        credits = Credits(
            address(
                new ERC1967Proxy(
                    address(impl),
                    abi.encodeCall(Credits.initialize, (admin, biller, treasury, DEFAULT_CAP, MAX_CHARGE))
                )
            )
        );
        usdt = new MockStablecoin("USDT", 6);
        usd18 = new MockStablecoin("USD18", 18);
        vm.startPrank(admin);
        credits.setToken(address(usdt), true);
        credits.setToken(address(usd18), true);
        vm.stopPrank();
        usdt.mint(alice, 100e6);
        usd18.mint(alice, 100e18);
    }

    function _deposit(address who, uint256 amount) internal {
        vm.startPrank(who);
        usdt.approve(address(credits), amount);
        credits.deposit(address(usdt), amount, who);
        vm.stopPrank();
    }

    function test_depositCreditsMicroUsd() public {
        _deposit(alice, 10e6);
        assertEq(credits.balanceOf(alice), 10e6);
        assertEq(credits.totalCredits(), 10e6);
        assertEq(credits.tokenConfig(address(usdt)).reserve, 10e6);
        assertEq(usdt.balanceOf(address(credits)), 10e6);
    }

    function test_deposit18DecimalsNormalizes() public {
        vm.startPrank(alice);
        usd18.approve(address(credits), 5e18);
        uint256 c = credits.deposit(address(usd18), 5e18, alice);
        vm.stopPrank();
        assertEq(c, 5e6);
        assertEq(credits.balanceOf(alice), 5e6);
    }

    function test_depositDustReverts() public {
        vm.startPrank(alice);
        usd18.approve(address(credits), 1e18 + 1);
        vm.expectRevert(Credits.DustAmount.selector);
        credits.deposit(address(usd18), 1e18 + 1, alice);
        vm.stopPrank();
    }

    function test_depositForAnotherAccount() public {
        vm.startPrank(alice);
        usdt.approve(address(credits), 3e6);
        credits.deposit(address(usdt), 3e6, bob);
        vm.stopPrank();
        assertEq(credits.balanceOf(bob), 3e6);
        assertEq(credits.balanceOf(alice), 0);
    }

    function test_depositUnacceptedTokenReverts() public {
        MockStablecoin other = new MockStablecoin("X", 6);
        vm.expectRevert(Credits.TokenNotAccepted.selector);
        credits.deposit(address(other), 1e6, alice);
    }

    function test_setTokenRejectsLowDecimals() public {
        MockStablecoin low = new MockStablecoin("L", 2);
        vm.prank(admin);
        vm.expectRevert(Credits.UnsupportedDecimals.selector);
        credits.setToken(address(low), true);
    }

    function test_chargeMovesCreditsToRevenue() public {
        _deposit(alice, 10e6);
        vm.expectEmit(true, true, true, true);
        emit Credits.Charged(alice, 1_234, bytes32("run-1"));
        vm.prank(biller);
        credits.charge(alice, 1_234, bytes32("run-1"));
        assertEq(credits.balanceOf(alice), 10e6 - 1_234);
        assertEq(credits.revenue(), 1_234);
        assertEq(credits.totalCredits(), 10e6 - 1_234);
    }

    function test_chargeRefCannotRepeat() public {
        _deposit(alice, 10e6);
        vm.startPrank(biller);
        credits.charge(alice, 1, bytes32("r"));
        vm.expectRevert(Credits.RefUsed.selector);
        credits.charge(alice, 1, bytes32("r"));
        vm.stopPrank();
    }

    function test_onlyBillerCharges() public {
        _deposit(alice, 10e6);
        bytes32 role = credits.BILLER_ROLE();
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, bob, role));
        credits.charge(alice, 1, bytes32("r"));
    }

    function test_chargeAboveBalanceReverts() public {
        _deposit(alice, 1e6);
        vm.prank(biller);
        vm.expectRevert(Credits.InsufficientCredits.selector);
        credits.charge(alice, 1e6 + 1, bytes32("r"));
    }

    function test_chargeAboveMaxPerCallReverts() public {
        _deposit(alice, 10e6);
        vm.prank(biller);
        vm.expectRevert(Credits.ChargeTooLarge.selector);
        credits.charge(alice, MAX_CHARGE + 1, bytes32("r"));
    }

    function test_defaultDailyCapEnforcedAndResets() public {
        _deposit(alice, 50e6);
        vm.startPrank(biller);
        for (uint256 i; i < 10; ++i) {
            credits.charge(alice, 2e6, bytes32(i + 1));
        }
        vm.expectRevert(Credits.DailyCapExceeded.selector);
        credits.charge(alice, 1, bytes32("over"));
        vm.stopPrank();
        (, uint256 left) = credits.remainingToday(alice);
        assertEq(left, 0);

        vm.warp(block.timestamp + 1 days);
        (, left) = credits.remainingToday(alice);
        assertEq(left, DEFAULT_CAP);
        vm.prank(biller);
        credits.charge(alice, 1, bytes32("next-day"));
    }

    function test_userSetsOwnCap() public {
        _deposit(alice, 10e6);
        vm.prank(alice);
        credits.setDailyCap(1e6);
        (uint256 cap,) = credits.remainingToday(alice);
        assertEq(cap, 1e6);
        vm.startPrank(biller);
        credits.charge(alice, 1e6, bytes32("a"));
        vm.expectRevert(Credits.DailyCapExceeded.selector);
        credits.charge(alice, 1, bytes32("b"));
        vm.stopPrank();
    }

    function test_chargeBatch() public {
        _deposit(alice, 10e6);
        usdt.mint(bob, 10e6);
        _deposit(bob, 10e6);
        address[] memory accts = new address[](2);
        accts[0] = alice;
        accts[1] = bob;
        uint256[] memory amts = new uint256[](2);
        amts[0] = 100;
        amts[1] = 200;
        bytes32[] memory refs = new bytes32[](2);
        refs[0] = "a";
        refs[1] = "b";
        vm.prank(biller);
        credits.chargeBatch(accts, amts, refs);
        assertEq(credits.revenue(), 300);
    }

    function test_chargeBatchLengthMismatch() public {
        vm.prank(biller);
        vm.expectRevert(Credits.LengthMismatch.selector);
        credits.chargeBatch(new address[](2), new uint256[](1), new bytes32[](2));
    }

    function test_withdrawUnusedCredits() public {
        _deposit(alice, 10e6);
        vm.prank(biller);
        credits.charge(alice, 1e6, bytes32("r"));
        vm.prank(alice);
        uint256 amount = credits.withdraw(address(usdt), 9e6, alice);
        assertEq(amount, 9e6);
        assertEq(usdt.balanceOf(alice), 99e6);
        assertEq(credits.balanceOf(alice), 0);
        assertEq(credits.tokenConfig(address(usdt)).reserve, 1e6);
    }

    function test_withdrawWorksWhilePaused() public {
        _deposit(alice, 10e6);
        vm.prank(admin);
        credits.pause();
        vm.prank(alice);
        credits.withdraw(address(usdt), 10e6, alice);
        assertEq(usdt.balanceOf(alice), 100e6);
    }

    function test_pauseBlocksDepositAndCharge() public {
        _deposit(alice, 10e6);
        vm.prank(admin);
        credits.pause();
        vm.prank(biller);
        vm.expectRevert(PausableUpgradeable.EnforcedPause.selector);
        credits.charge(alice, 1, bytes32("r"));
        vm.startPrank(alice);
        usdt.approve(address(credits), 1e6);
        vm.expectRevert(PausableUpgradeable.EnforcedPause.selector);
        credits.deposit(address(usdt), 1e6, alice);
        vm.stopPrank();
    }

    function test_withdrawMoreThanBalanceReverts() public {
        _deposit(alice, 1e6);
        vm.prank(alice);
        vm.expectRevert(Credits.InsufficientCredits.selector);
        credits.withdraw(address(usdt), 1e6 + 1, alice);
    }

    function test_withdrawInTokenWithoutReserveReverts() public {
        _deposit(alice, 1e6); // only USDT reserve
        vm.prank(alice);
        vm.expectRevert(Credits.InsufficientReserve.selector);
        credits.withdraw(address(usd18), 1e6, alice);
    }

    function test_creditExternalX402TopUp() public {
        // x402 settles straight to the contract (PayTo), then the biller credits the payer once.
        vm.prank(alice);
        usdt.transfer(address(credits), 5e6);
        vm.prank(biller);
        credits.creditExternal(alice, address(usdt), 5e6, bytes32("0xsettlement"));
        assertEq(credits.balanceOf(alice), 5e6);
        vm.prank(biller);
        vm.expectRevert(Credits.RefUsed.selector);
        credits.creditExternal(alice, address(usdt), 5e6, bytes32("0xsettlement"));
    }

    function test_creditExternalCannotMintUnbacked() public {
        _deposit(alice, 10e6); // accounted, not spare
        vm.prank(biller);
        vm.expectRevert(Credits.UnbackedCredit.selector);
        credits.creditExternal(bob, address(usdt), 1e6, bytes32("fake"));
    }

    function test_withdrawRevenueToTreasury() public {
        _deposit(alice, 10e6);
        vm.prank(biller);
        credits.charge(alice, 2e6, bytes32("r"));
        vm.prank(admin);
        credits.withdrawRevenue(address(usdt), 2e6);
        assertEq(usdt.balanceOf(treasury), 2e6);
        assertEq(credits.revenue(), 0);
        vm.prank(admin);
        vm.expectRevert(Credits.InsufficientRevenue.selector);
        credits.withdrawRevenue(address(usdt), 1);
    }

    function test_delistedTokenStillPaysOut() public {
        _deposit(alice, 10e6);
        vm.prank(admin);
        credits.setToken(address(usdt), false);
        vm.prank(alice);
        credits.withdraw(address(usdt), 10e6, alice);
        assertEq(usdt.balanceOf(alice), 100e6);
    }

    function test_onlyUpgraderUpgrades() public {
        Credits next = new Credits();
        bytes32 role = credits.UPGRADER_ROLE();
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, alice, role));
        credits.upgradeToAndCall(address(next), "");
        _deposit(alice, 3e6);
        vm.prank(admin);
        credits.upgradeToAndCall(address(next), "");
        assertEq(credits.balanceOf(alice), 3e6);
    }

    /// Invariant-style fuzz: whatever happens, token reserves always cover credits + revenue.
    function testFuzz_reservesCoverLiabilities(uint96 dep, uint96 chg, uint96 wd) public {
        uint256 d = bound(dep, 1, 100e6);
        _deposit(alice, d);
        uint256 c = bound(chg, 0, d < MAX_CHARGE ? d : MAX_CHARGE);
        if (c > 0) {
            vm.prank(biller);
            credits.charge(alice, c, bytes32("r"));
        }
        uint256 w = bound(wd, 0, d - c);
        if (w > 0) {
            vm.prank(alice);
            credits.withdraw(address(usdt), w, alice);
        }
        assertEq(credits.tokenConfig(address(usdt)).reserve, credits.totalCredits() + credits.revenue());
        assertEq(usdt.balanceOf(address(credits)), credits.tokenConfig(address(usdt)).reserve);
    }
}
