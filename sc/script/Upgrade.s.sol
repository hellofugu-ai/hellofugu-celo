// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Script, console} from "forge-std/Script.sol";
import {Upgrades, Options} from "openzeppelin-foundry-upgrades/Upgrades.sol";

/// Upgrades one proxy to a new implementation after OpenZeppelin's storage-layout check.
/// Env: PRIVATE_KEY, PROXY, CONTRACT (e.g. "Credits.sol"), REFERENCE (e.g. "build-info-v1:Credits"
/// or a previous "Credits.sol" artifact path; see openzeppelin-foundry-upgrades docs).
contract Upgrade is Script {
    function run() external {
        uint256 pk = vm.envUint("PRIVATE_KEY");
        address proxy = vm.envAddress("PROXY");
        string memory name = vm.envString("CONTRACT");
        Options memory opts;
        opts.referenceContract = vm.envString("REFERENCE");
        vm.startBroadcast(pk);
        Upgrades.upgradeProxy(proxy, name, "", opts);
        vm.stopBroadcast();
        console.log("upgraded", proxy, "impl", Upgrades.getImplementationAddress(proxy));
    }
}
