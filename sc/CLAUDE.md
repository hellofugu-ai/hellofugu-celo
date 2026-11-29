# CLAUDE.md — sc/

Solidity contracts on Celo: `MindRegistry` and `Credits`. Owner: Axel. Interface, commands and deploy steps are in `README.md`.

**Update this file and `README.md` in the same change whenever the interface, commands, deployed addresses or library versions change.** Root rules in `/CLAUDE.md` also apply.

## Stack

- Foundry (forge 1.7.x), solc **0.8.28**, `evm_version = cancun`, optimizer 200 runs.
- OpenZeppelin `openzeppelin-contracts` and `openzeppelin-contracts-upgradeable` **v5.7.0**, `openzeppelin-foundry-upgrades` v0.4.4 (git submodules in `lib/`). Do not bump during the hackathon.
- Use the `evm-foundry` and `solidity-auditor` skills; run the auditor before a mainnet deploy.

## Deployed

- Celo Sepolia v0.1.0 (29 Nov 2026): MindRegistry `0x56979C925faA2b84637f2991c31fD6B1b33624b0`, Credits `0xf93eDd26E4F8065F3B1D99785b1DFcc82faa0810`, verified. Details in `README.md`. Mainnet: not deployed.

## Conventions

- **Upgradeable, always.** UUPS (`UUPSUpgradeable`), `_disableInitializers()` in the constructor, state in an ERC-7201 namespaced struct (`@custom:storage-location`), never in plain state variables. Only append fields to the storage structs.
- Deploy and upgrade only through `script/Deploy.s.sol` / `script/Upgrade.s.sol` (OpenZeppelin `Upgrades`), never with a raw `new ERC1967Proxy` on a real network.
- **Every deployed contract is verified** on Celoscan (`--verify`, Etherscan v2 key). A deploy without verification is not done.
- Custom errors, events for every state change, `SafeERC20`, `ReentrancyGuardTransient` on functions that move tokens; effects before interactions.
- `Credits`: credits are micro-USD (6 decimals); only dollar stablecoins; withdrawals must keep working while paused; never add a path that mints credits without a matching token reserve.
- Celo Sepolia first. **Mainnet deploys, upgrades and role changes need Axel's explicit approval each time.**
- Mainnet transactions the product sends must carry the hackathon's ERC-8021 attribution tag (`/CLAUDE.md`). Admin deploys do not need it.
- `.env` holds `PRIVATE_KEY`; never print, log or commit it.
