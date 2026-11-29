// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console} from "forge-std/Script.sol";
import {Upgrades} from "openzeppelin-foundry-upgrades/Upgrades.sol";
import {MindRegistry} from "../src/MindRegistry.sol";
import {Credits} from "../src/Credits.sol";

/// Deploys MindRegistry and Credits behind UUPS proxies (OpenZeppelin Upgrades validates both),
/// allowlists the dollar stablecoins, and writes the addresses to deployments/<chainId>.json.
///
/// Env: PRIVATE_KEY (deployer, becomes admin unless ADMIN is set), BILLER (engine billing key address),
/// TREASURY, CREDIT_TOKENS (comma-separated dollar stablecoin addresses), optional DEFAULT_DAILY_CAP and
/// MAX_CHARGE_PER_CALL in micro-USD.
contract Deploy is Script {
    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address deployer = vm.addr(pk);
        address admin = vm.envOr("ADMIN", deployer);
        address biller = vm.envAddress("BILLER");
        address treasury = vm.envOr("TREASURY", admin);
        address[] memory tokens = vm.envAddress("CREDIT_TOKENS", ",");
        uint256 dailyCap = vm.envOr("DEFAULT_DAILY_CAP", uint256(20e6)); // $20/day
        uint256 maxCharge = vm.envOr("MAX_CHARGE_PER_CALL", uint256(2e6)); // $2/call

        vm.startBroadcast(pk);

        address registry =
            Upgrades.deployUUPSProxy("MindRegistry.sol", abi.encodeCall(MindRegistry.initialize, (deployer)));
        // Deployer is admin during setup so it can allowlist tokens, then hands over.
        address credits = Upgrades.deployUUPSProxy(
            "Credits.sol", abi.encodeCall(Credits.initialize, (deployer, biller, treasury, dailyCap, maxCharge))
        );

        for (uint256 i; i < tokens.length; ++i) {
            Credits(credits).setToken(tokens[i], true);
            MindRegistry(registry).setPriceToken(tokens[i], true);
        }

        if (admin != deployer) {
            Credits c = Credits(credits);
            c.grantRole(c.DEFAULT_ADMIN_ROLE(), admin);
            c.grantRole(c.UPGRADER_ROLE(), admin);
            c.grantRole(c.PAUSER_ROLE(), admin);
            c.renounceRole(c.PAUSER_ROLE(), deployer);
            c.renounceRole(c.UPGRADER_ROLE(), deployer);
            c.renounceRole(c.DEFAULT_ADMIN_ROLE(), deployer);
            MindRegistry(registry).transferOwnership(admin); // admin must call acceptOwnership()
        }

        vm.stopBroadcast();

        address registryImpl = Upgrades.getImplementationAddress(registry);
        address creditsImpl = Upgrades.getImplementationAddress(credits);
        console.log("MindRegistry proxy", registry, "impl", registryImpl);
        console.log("Credits proxy", credits, "impl", creditsImpl);

        string memory key = "deployment";
        vm.serializeUint(key, "chainId", block.chainid);
        vm.serializeAddress(key, "admin", admin);
        vm.serializeAddress(key, "biller", biller);
        vm.serializeAddress(key, "treasury", treasury);
        vm.serializeAddress(key, "creditTokens", tokens);
        vm.serializeAddress(key, "mindRegistry", registry);
        vm.serializeAddress(key, "mindRegistryImpl", registryImpl);
        vm.serializeAddress(key, "credits", credits);
        string memory json = vm.serializeAddress(key, "creditsImpl", creditsImpl);
        vm.writeJson(json, string.concat("deployments/", vm.toString(block.chainid), ".json"));
    }
}
