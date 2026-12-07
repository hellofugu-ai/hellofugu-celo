---
title: Updates
description: Dated changes to HelloFugu's security, verification and availability, each backed by the repository.
---

### HelloFugu live on Celo mainnet
Published 7 December 2026 · Contracts

MindRegistry and Credits v0.1.0 are deployed on Celo mainnet (chain 42220) as UUPS proxies through OpenZeppelin Upgrades, and both proxies and implementations are source-verified on Celoscan: [MindRegistry](https://celoscan.io/address/0x76D244A28a99c835E36FAA578d2a07722E357D41#code) and [Credits](https://celoscan.io/address/0x0Da7dBe928a9eb7b4d2D3652949FFD495B9A9c49#code). The hosted backend and the web app now run on mainnet, with the same limits: $2 per charge and $20 a day per account by default. First mainnet transactions, each tagged with the ERC-8021 attribution code `celo_3c136e002892`: an owner's 0.1 USDC [credit top-up](https://celoscan.io/tx/0x4e03b1cb148ec8934994f10c412acc06ff348974d1489beb80269afb57b16193), the Mind's [session grant](https://celoscan.io/tx/0x17a57f4f5832e1a6b47b788d3dabe4b789a6a7b4e6293bd8c411985abe7e3c9a) from the owner's Altana wallet, a [credit top-up sent by the Mind](https://celoscan.io/tx/0x1398f84d47d0cf51ab8b0345c9ce4295133d1f54f201df8014e26297bc540a6e) through that session, and a 0.01 USDC [x402 payment](https://celoscan.io/tx/0xb22680e054bd6e2d0a007c4e33f3197f0f7c53882b08d23251c13d640cc0ab23) to a Self-verified service. The Mind's wallet `0xf9EFfc6322bc7b973bB38CCEdE6B7EAC94Fac67D` holds ERC-8004 agent [#10338](https://celoscan.io/tx/0xcd5a6f01debafe72124de19416952bff52a828b5007c93c320e32db2dee50129) and Self Agent ID #302. See [the contracts README](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/sc/README.md).

### First pay-as-you-go charge on Celo Sepolia
Published 29 November 2026 · Credits

A live end-to-end check charged one reply on chain: `z-ai/glm-5.3-flash`, 6768 input and 44 output tokens, $0.00056344 at NEAR AI's price, charged $0.00062 by the biller key on the Credits contract in [tx `0x0abb9778…`](https://sepolia.celoscan.io/tx/0x0abb9778f2d21a75a5cec6d714b363eca2892810142ec7b96854278aaabd142c), tagged with the ERC-8021 attribution code `celo_3c136e002892`.

### MindRegistry and Credits deployed and verified on Celo Sepolia
Published 29 November 2026 · Contracts

Both contracts are UUPS proxies deployed through OpenZeppelin Upgrades, v0.1.0, and both proxies and implementations are source-verified on Celoscan: [MindRegistry](https://sepolia.celoscan.io/address/0x56979C925faA2b84637f2991c31fD6B1b33624b0#code) and [Credits](https://sepolia.celoscan.io/address/0xf93eDd26E4F8065F3B1D99785b1DFcc82faa0810#code). Credits caps each charge at $2 and each account at $20 a day by default. Celo mainnet followed on 7 December 2026. See [the contracts README](https://github.com/hellofugu-ai/hellofugu-celo/blob/main/sc/README.md).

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
