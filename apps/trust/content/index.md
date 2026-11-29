---
title: Trust Center
description: How HelloFugu keeps an AI agent's money rules out of the model's reach, with every claim linked to something you can check yourself.
---

HelloFugu gives a person an AI agent that can pay, so the limits that matter sit outside the model: the owner approves, the wallet's policy is checked in a TEE before signing, and every reply carries a proof from NEAR AI Cloud's TEE. This Trust Center lists what is protected, how it is protected, and where each claim can be verified.

## Scope and controls

What each part of HelloFugu is covered by. Every "Yes" links to its proof. "N/A" means the control does not apply to that part.

| Scope | TEE-verified | Policy enforced before signing | Source verified (NEP-330, SourceScan) | Source public | Testnet only |
|---|---|---|---|---|---|
| Chat inference (NEAR AI Cloud) | [Yes](https://proof.t16z.com/reports/1b374e5b10031496c6c45bc7749038d7e7cd26a16996455f893b6b5dd44a9db2) | N/A | N/A | [Yes](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/engine/src/verify.ts) | N/A |
| Mind wallet (OutLayer) | N/A | [Yes](https://testnet.nearblocks.io/txns/DhKqbLAX3zhH2tP3kJDx5Xsk8ZkMByfJbYLyWYyivXXZ) | N/A | [Yes](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/apps/be/src/wallets.ts) | [Yes](https://github.com/hellofugu-ai/hellofugu-celo#hackathon-phase-testnet) |
| Mind registry contract | N/A | N/A | [Yes](https://testnet.nearblocks.io/address/hellofugu-registry.testnet?tab=contract) | [Yes](https://github.com/hellofugu-ai/hellofugu-celo/tree/main/sc) | [Yes](https://testnet.nearblocks.io/address/hellofugu-registry.testnet) |
| Swarm auction contract | N/A | N/A | [Yes](https://testnet.nearblocks.io/address/auction.hellofugu-swarm.testnet?tab=contract) | [Yes](https://github.com/hellofugu-ai/hellofugu-celo/tree/main/sc/swarm) | [Yes](https://testnet.nearblocks.io/address/auction.hellofugu-swarm.testnet) |
| Hosted demo (app and API) | N/A | N/A | N/A | [Yes](https://github.com/hellofugu-ai/hellofugu-celo) | [Yes](https://github.com/hellofugu-ai/hellofugu-celo#hackathon-phase-testnet) |

"Source public" means the code is published to be read and run locally; the license is all rights reserved, not an open-source license ([LICENSE](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/LICENSE)). The hosted API names the commit it runs at [api.hellofugu.xyz/v1/health](https://api.hellofugu.xyz/v1/health) (`revision`).

## Controls

HelloFugu holds no compliance certification. These are the controls that exist in the code, each with where to check it.

### Owner approval for every payment
Nothing is paid until the owner approves, in the app or in Telegram, unless the owner turned on a rule for small payments to listed addresses. See [Wallet, limits and approvals](https://docs.hellofugu.xyz/wallet-and-approvals).

### Wallet policy checked in a TEE
Per-payment limit, daily limit and allowed addresses are stored on NEAR and checked by OutLayer in a TEE before signing. A refused payment has no transaction. [Policy tx](https://testnet.nearblocks.io/txns/DhKqbLAX3zhH2tP3kJDx5Xsk8ZkMByfJbYLyWYyivXXZ).

### Freeze in one signature
The owner signs one transaction and every later payment ends `wallet_frozen`. [Freeze tx](https://testnet.nearblocks.io/txns/HHGf2pqGRGTEJuA7wn4R18swFC4ssL6XMyXyogFHkDgu).

### Verified replies
Each reply's signature is checked against NEAR AI Cloud's TEE attestation before the badge shows, and the proof opens on Phala's TEE Explorer. See [Verified replies](https://docs.hellofugu.xyz/verified-replies).

### Secrets the model never sees
API keys are encrypted with AES-256-GCM and filled in only by the tool, for the hosts the owner listed. A test scans every table for them. See [Connections and keys](https://docs.hellofugu.xyz/connections).

### Verified contract source
Both contracts were built reproducibly and verified through SourceScan, so anyone can rebuild them and compare the code hash. See [Receipts and smart contracts](https://docs.hellofugu.xyz/contracts).
