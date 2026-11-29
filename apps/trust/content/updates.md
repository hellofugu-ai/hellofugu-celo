---
title: Updates
description: Dated changes to HelloFugu's security, verification and availability, each backed by the repository.
---

### First pay-as-you-go charge on Celo Sepolia
Published 29 November 2026 · Credits

A live end-to-end check charged one reply on chain: `z-ai/glm-5.3-flash`, 6768 input and 44 output tokens, $0.00056344 at NEAR AI's price, charged $0.00062 by the biller key on the Credits contract in [tx `0x0abb9778…`](https://sepolia.celoscan.io/tx/0x0abb9778f2d21a75a5cec6d714b363eca2892810142ec7b96854278aaabd142c), tagged with the ERC-8021 attribution code `celo_3c136e002892`.

### MindRegistry and Credits deployed and verified on Celo Sepolia
Published 29 November 2026 · Contracts

Both contracts are UUPS proxies deployed through OpenZeppelin Upgrades, v0.1.0, and both proxies and implementations are source-verified on Celoscan: [MindRegistry](https://sepolia.celoscan.io/address/0x56979C925faA2b84637f2991c31fD6B1b33624b0#code) and [Credits](https://sepolia.celoscan.io/address/0xf93eDd26E4F8065F3B1D99785b1DFcc82faa0810#code). Credits caps each charge at $2 and each account at $20 a day by default. Celo mainnet is not deployed yet. See [the contracts README](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/sc/README.md).

### Minds act from the owner's Altana wallet
Published 29 November 2026 · Wallet

A Mind no longer has a wallet key of its own. It spends from its owner's Altana smart agentic wallet through a session key the owner grants with their passkey: daily caps per stablecoin, a contract allowlist and an expiry, revocable in one transaction. HelloFugu stores only that session, encrypted. See [`apps/be/src/wallets.ts`](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/apps/be/src/wallets.ts).

### Status page checks the Celo services
Published 29 November 2026 · Availability

[status.hellofugu.xyz](https://status.hellofugu.xyz) now checks Celo RPC, the Altana wallet relay, the x402 facilitator and Textile FX quotes, next to HelloFugu's API and engine, NEAR AI Cloud and the TEE Explorer. See [`apps/be/src/status.ts`](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/apps/be/src/status.ts).

### Status page live, after two provider outages
Published 13 November 2026 · Availability

[status.hellofugu.xyz](https://status.hellofugu.xyz) checks HelloFugu and its providers every 5 minutes. It was built after two outages from outside HelloFugu's code in one night: NEAR AI embeddings hung, and a quote API timed out. Minds now say plainly when a provider is down and point to the status page.

### Check a verified reply on Phala's TEE Explorer
Published 12 November 2026 · Verification

**Check it in TEE Explorer** uploads a run's Intel quote and opens a report that reads VERIFIED. Only the quote leaves, no conversation text.

### View proof behind the Verified badge
Published 11 November 2026 · Verification

Every verified reply keeps its proof (signatures, hashes and Intel's TDX quote), and the owner can open it from the badge.
