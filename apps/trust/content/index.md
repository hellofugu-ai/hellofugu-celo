---
title: Trust Center
description: How HelloFugu keeps an AI agent's money rules out of the model's reach on Celo, with every claim linked to something you can check yourself.
---

HelloFugu gives a person an AI agent (a Mind) that can pay, so the limits that matter sit outside the model: the Mind spends from its owner's Altana wallet through a session key with on-chain caps, every money move waits for the owner's approval, the Credits contract bounds what a reply can cost, and every reply carries a proof from NEAR AI Cloud's TEE. This Trust Center lists what is protected, how it is protected, and where each claim can be verified.

## Scope and controls

What each part of HelloFugu is covered by. Every "Yes" links to its proof. "N/A" means the control does not apply to that part.

| Scope | TEE-verified | Limits enforced on chain | Source verified (Celoscan) | Source public |
|---|---|---|---|---|
| Chat inference (NEAR AI Cloud) | [Yes](https://proof.t16z.com/reports/1b374e5b10031496c6c45bc7749038d7e7cd26a16996455f893b6b5dd44a9db2) | N/A | N/A | [Yes](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/engine/src/verify.ts) |
| Mind wallet (owner's Altana wallet, session key) | N/A | [Yes](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/apps/be/src/wallets.ts) | N/A | [Yes](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/apps/be/src/wallets.ts) |
| Credits contract (pay as you go) | N/A | [Yes](https://sepolia.celoscan.io/tx/0x0abb9778f2d21a75a5cec6d714b363eca2892810142ec7b96854278aaabd142c) | [Yes](https://celoscan.io/address/0xE9aFfC39B9FDc19aDA63C7D85Ed549500dA3568E#code) | [Yes](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/sc/src/Credits.sol) |
| MindRegistry contract | N/A | N/A | [Yes](https://celoscan.io/address/0xbe4dd1f7B26CD1c42cCE5D19E66250b662Aa5d29#code) | [Yes](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/sc/src/MindRegistry.sol) |
| Hosted demo (app and API) | N/A | N/A | N/A | [Yes](https://github.com/hellofugu-ai/hellofugu-celo) |

Both contracts run on Celo mainnet (chain 42220) since 7 December 2026: MindRegistry [`0x76D244A28a99c835E36FAA578d2a07722E357D41`](https://celoscan.io/address/0x76D244A28a99c835E36FAA578d2a07722E357D41) and Credits [`0x0Da7dBe928a9eb7b4d2D3652949FFD495B9A9c49`](https://celoscan.io/address/0x0Da7dBe928a9eb7b4d2D3652949FFD495B9A9c49). They were first deployed and tested on Celo Sepolia (29 November 2026), where the live charge in the table was made ([deployments](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/sc/README.md#deployed)). "Source public" means the code is published to be read and run locally; the license is all rights reserved, not an open-source license ([LICENSE](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/LICENSE)). The hosted API names the commit it runs at [api.hellofugu.xyz/v1/health](https://api.hellofugu.xyz/v1/health) (`revision`).

## Controls

HelloFugu holds no compliance certification. These are the controls that exist in the code, each with where to check it.

### Owner approval for every money move
Payments, x402 purchases on the agent marketplace, Textile FX swaps, LI.FI bridge sends and credit top-ups from the Mind's wallet all wait for the owner's approval. The only exception is a payment rule the owner sets: up to an amount, to addresses the owner listed. Swaps, bridges, top-ups and paid requests always ask. See [`engine/src/celo.ts`](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/engine/src/celo.ts) (`requireApproval`) and [`engine/src/autoApprove.ts`](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/engine/src/autoApprove.ts).

### Session limits enforced on chain
The Mind spends from its owner's Altana smart agentic wallet through a session key the owner grants with their passkey: a daily spend cap per stablecoin, a contract allowlist and an expiry, held by the wallet on chain and revocable in one transaction. The backend refuses a session with no allowlist, an expiry over 90 days, or a key the wallet does not hold on chain. See [`apps/be/src/wallets.ts`](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/apps/be/src/wallets.ts).

### The owner keeps the wallet
The owner's passkey is the wallet's admin. HelloFugu stores only the session half, encrypted, and never the owner key, so it cannot raise a cap, add a contract or move funds outside the session. Deleting a Mind leaves the wallet and its funds with the owner. See [`apps/be/src/wallets.ts`](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/apps/be/src/wallets.ts).

### Credits contract limits
Every charge for a reply is capped per call ($2) and by the account's daily cap ($20 by default, which the owner can change with `setDailyCap`), each charge ref works once, and unused credits can be withdrawn at any time, even while the contract is paused. See [`sc/src/Credits.sol`](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/sc/src/Credits.sol), its [verified source on Celoscan](https://celoscan.io/address/0xE9aFfC39B9FDc19aDA63C7D85Ed549500dA3568E#code) and a [live charge on Celo Sepolia](https://sepolia.celoscan.io/tx/0x0abb9778f2d21a75a5cec6d714b363eca2892810142ec7b96854278aaabd142c).

### Verified replies
Each reply's signature is checked against NEAR AI Cloud's TEE attestation before the badge shows, and the proof opens on Phala's TEE Explorer. See [Verified replies](https://docs.hellofugu.xyz/verified-replies).

### Secrets the model never sees
API keys are encrypted with AES-256-GCM and filled in only by the tool, for the hosts the owner listed. The wallet session and the Self agent key are encrypted the same way, bound to their Mind. See [`apps/be/src/crypto.ts`](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/apps/be/src/crypto.ts) and [Connections and keys](https://docs.hellofugu.xyz/connections).

### Verified contract source
MindRegistry and Credits are UUPS proxies; both proxies and both implementations are source-verified on Celoscan. See [MindRegistry](https://celoscan.io/address/0x76D244A28a99c835E36FAA578d2a07722E357D41#code), [Credits](https://celoscan.io/address/0x0Da7dBe928a9eb7b4d2D3652949FFD495B9A9c49#code) and [Contracts](https://docs.hellofugu.xyz/contracts) on Celo mainnet; the Celo Sepolia deployment is verified the same way ([MindRegistry](https://sepolia.celoscan.io/address/0x56979C925faA2b84637f2991c31fD6B1b33624b0#code), [Credits](https://sepolia.celoscan.io/address/0xf93eDd26E4F8065F3B1D99785b1DFcc82faa0810#code)).
