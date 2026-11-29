// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {ERC1967Proxy} from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import {OwnableUpgradeable} from "@openzeppelin/contracts-upgradeable/access/OwnableUpgradeable.sol";
import {MindRegistry} from "../src/MindRegistry.sol";
import {MockStablecoin} from "./mocks/MockStablecoin.sol";

contract MindRegistryTest is Test {
    MindRegistry reg;
    MockStablecoin usdt;
    address admin = makeAddr("admin");
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");
    address wallet = makeAddr("altana-wallet");

    function setUp() public {
        MindRegistry impl = new MindRegistry();
        reg = MindRegistry(address(new ERC1967Proxy(address(impl), abi.encodeCall(MindRegistry.initialize, (admin)))));
        usdt = new MockStablecoin("USDT", 6);
        vm.prank(admin);
        reg.setPriceToken(address(usdt), true);

        vm.prank(alice);
        reg.registerMind("penny", "ipfs://penny", wallet);
        vm.prank(bob);
        reg.publishSkill("pay", "ipfs://pay", address(0), 0);
    }

    function test_registerRecordsOwnerAndWallet() public view {
        MindRegistry.Mind memory m = reg.getMind("penny");
        assertEq(m.owner, alice);
        assertEq(m.wallet, wallet);
        assertEq(reg.totalMinds(), 1);
        string[] memory ids = reg.mindsOf(alice, 0, 0);
        assertEq(ids.length, 1);
        assertEq(ids[0], "penny");
        assertEq(reg.version(), "0.1.0");
    }

    function test_registerEmitsEvent() public {
        vm.expectEmit(true, true, true, true);
        emit MindRegistry.MindRegistered("rex", alice, wallet);
        vm.prank(alice);
        reg.registerMind("rex", "ipfs://rex", wallet);
    }

    function test_revertDuplicateMind() public {
        vm.prank(bob);
        vm.expectRevert(MindRegistry.MindExists.selector);
        reg.registerMind("penny", "ipfs://x", wallet);
    }

    function test_revertBadIds() public {
        vm.startPrank(alice);
        vm.expectRevert(MindRegistry.InvalidId.selector);
        reg.registerMind("Penny!", "", wallet);
        vm.expectRevert(MindRegistry.InvalidId.selector);
        reg.registerMind("", "", wallet);
        vm.expectRevert(MindRegistry.InvalidId.selector);
        reg.registerMind(string(new bytes(65)), "", wallet);
        vm.stopPrank();
    }

    function test_revertLongUri() public {
        vm.prank(alice);
        vm.expectRevert(MindRegistry.UriTooLong.selector);
        reg.registerMind("rex", string(new bytes(257)), wallet);
    }

    function test_revertZeroWallet() public {
        vm.prank(alice);
        vm.expectRevert(MindRegistry.ZeroAddress.selector);
        reg.registerMind("rex", "", address(0));
    }

    function test_linkIdentity() public {
        vm.prank(alice);
        reg.linkIdentity("penny", 42, 7);
        MindRegistry.Mind memory m = reg.getMind("penny");
        assertEq(m.agentId, 42);
        assertEq(m.selfAgentId, 7);
    }

    function test_onlyOwnerLinksIdentity() public {
        vm.prank(bob);
        vm.expectRevert(MindRegistry.NotMindOwner.selector);
        reg.linkIdentity("penny", 1, 1);
    }

    function test_setWallet() public {
        address w2 = makeAddr("w2");
        vm.prank(alice);
        reg.setWallet("penny", w2);
        assertEq(reg.getMind("penny").wallet, w2);
    }

    function test_equipAndUnequipFreeSkill() public {
        vm.startPrank(alice);
        reg.equipSkill("penny", "pay");
        assertEq(reg.getMind("penny").skills.length, 1);
        vm.expectRevert(MindRegistry.SkillAlreadyEquipped.selector);
        reg.equipSkill("penny", "pay");
        reg.unequipSkill("penny", "pay");
        assertEq(reg.getMind("penny").skills.length, 0);
        vm.expectRevert(MindRegistry.SkillNotEquipped.selector);
        reg.unequipSkill("penny", "pay");
        vm.stopPrank();
    }

    function test_equipPricedSkillPaysPublisher() public {
        vm.prank(bob);
        reg.publishSkill("pro", "ipfs://pro", address(usdt), 2e6);
        usdt.mint(alice, 5e6);
        vm.startPrank(alice);
        usdt.approve(address(reg), 2e6);
        vm.expectEmit(true, true, true, true);
        emit MindRegistry.SkillEquipped("penny", "pro", bob, address(usdt), 2e6);
        reg.equipSkill("penny", "pro");
        vm.stopPrank();
        assertEq(usdt.balanceOf(bob), 2e6);
        assertEq(usdt.balanceOf(alice), 3e6);
        assertEq(usdt.balanceOf(address(reg)), 0);
    }

    function test_equipPricedSkillWithoutApprovalReverts() public {
        vm.prank(bob);
        reg.publishSkill("pro", "ipfs://pro", address(usdt), 2e6);
        usdt.mint(alice, 5e6);
        vm.prank(alice);
        vm.expectRevert();
        reg.equipSkill("penny", "pro");
        assertEq(reg.getMind("penny").skills.length, 0);
    }

    function test_publishWithUnlistedTokenReverts() public {
        MockStablecoin other = new MockStablecoin("XXX", 6);
        vm.prank(bob);
        vm.expectRevert(MindRegistry.TokenNotAllowed.selector);
        reg.publishSkill("pro", "", address(other), 1);
    }

    function test_delistedTokenBlocksEquip() public {
        vm.prank(bob);
        reg.publishSkill("pro", "", address(usdt), 1e6);
        vm.prank(admin);
        reg.setPriceToken(address(usdt), false);
        vm.prank(alice);
        vm.expectRevert(MindRegistry.TokenNotAllowed.selector);
        reg.equipSkill("penny", "pro");
    }

    function test_nonOwnerCannotEquip() public {
        vm.prank(bob);
        vm.expectRevert(MindRegistry.NotMindOwner.selector);
        reg.equipSkill("penny", "pay");
    }

    function test_cannotEquipUnpublished() public {
        vm.prank(alice);
        vm.expectRevert(MindRegistry.SkillNotFound.selector);
        reg.equipSkill("penny", "nope");
    }

    function test_skillCap() public {
        vm.startPrank(bob);
        for (uint256 i; i < 33; ++i) {
            reg.publishSkill(string.concat("s", vm.toString(i)), "", address(0), 0);
        }
        vm.stopPrank();
        vm.startPrank(alice);
        for (uint256 i; i < 32; ++i) {
            reg.equipSkill("penny", string.concat("s", vm.toString(i)));
        }
        vm.expectRevert(MindRegistry.SkillLimit.selector);
        reg.equipSkill("penny", "s32");
        vm.stopPrank();
    }

    function test_ownerMindCap() public {
        vm.startPrank(alice);
        for (uint256 i = 1; i < 100; ++i) {
            reg.registerMind(string.concat("m", vm.toString(i)), "", wallet);
        }
        vm.expectRevert(MindRegistry.OwnerMindLimit.selector);
        reg.registerMind("one-too-many", "", wallet);
        vm.stopPrank();
    }

    function test_mindsOfPaginates() public {
        vm.startPrank(alice);
        for (uint256 i; i < 5; ++i) {
            reg.registerMind(string.concat("m", vm.toString(i)), "", wallet);
        }
        vm.stopPrank();
        assertEq(reg.mindsOf(alice, 0, 0).length, 6);
        string[] memory page = reg.mindsOf(alice, 2, 2);
        assertEq(page.length, 2);
        assertEq(page[0], "m1");
        assertEq(page[1], "m2");
        assertEq(reg.mindsOf(alice, 10, 2).length, 0);
        assertEq(reg.mindsOf(bob, 0, 0).length, 0);
    }

    function test_onlyAdminSetsPriceToken() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(OwnableUpgradeable.OwnableUnauthorizedAccount.selector, alice));
        reg.setPriceToken(address(usdt), false);
    }

    function test_implementationCannotBeInitialized() public {
        MindRegistry impl = new MindRegistry();
        vm.expectRevert();
        impl.initialize(admin);
    }

    function test_onlyAdminUpgrades() public {
        MindRegistry next = new MindRegistry();
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(OwnableUpgradeable.OwnableUnauthorizedAccount.selector, alice));
        reg.upgradeToAndCall(address(next), "");

        vm.prank(admin);
        reg.upgradeToAndCall(address(next), "");
        // State survives the upgrade.
        assertEq(reg.getMind("penny").owner, alice);
    }

    function test_ownershipTransferIsTwoStep() public {
        vm.prank(admin);
        reg.transferOwnership(bob);
        assertEq(reg.owner(), admin);
        vm.prank(bob);
        reg.acceptOwnership();
        assertEq(reg.owner(), bob);
    }

    function testFuzz_validIdsRegister(uint8 len, uint256 seed) public {
        len = uint8(bound(len, 1, 64));
        bytes memory charset = "abcdefghijklmnopqrstuvwxyz0123456789-_";
        bytes memory id = new bytes(len);
        for (uint256 i; i < len; ++i) {
            id[i] = charset[uint256(keccak256(abi.encode(seed, i))) % charset.length];
        }
        vm.assume(keccak256(id) != keccak256("penny"));
        vm.prank(bob);
        reg.registerMind(string(id), "", wallet);
        assertEq(reg.getMind(string(id)).owner, bob);
    }
}
