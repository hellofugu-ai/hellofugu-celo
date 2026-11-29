# HelloFugu

AI agents ("Minds") that do real jobs with money on **Celo**: they pay in stablecoins, convert local currencies on Textile FX, bridge, and hire other agents per request over x402, always from their owner's own **Altana** smart agentic wallet and inside limits the chain enforces. Each reply runs on a **NEAR AI Cloud private TEE** model and is verifiable. Owners pay **as they go** from prepaid credits.

Built for Loops House **Agents Open for Business** (Celo). Tracks: Stablecoin Corridors (Textile FX), Altana Smart Agentic Wallets, Self Agent ID.

## The problem

An agent that works for someone has to pay for things: data, compute, a supplier, a bill. Today that means either giving an AI a card or a hot wallet (it can spend everything, and a prompt injection can make it), or approving every cent by hand (it is no longer an agent). And whoever runs the agent pays for its model on a subscription, whether it is used or not.

## What HelloFugu does

| Need | How (code) |
|---|---|
| The owner keeps custody | The Mind acts from the owner's Altana wallet (EIP-7702; the owner's passkey is the admin). The backend only holds a **session key** with per-token daily spend caps, a contract allowlist and an expiry, enforced on chain and revocable in one transaction (`apps/fe/src/modules/wallet/altana.ts`, `apps/be/src/wallets.ts`). |
| Nothing moves without the owner | Every money tool (`send_payment`, `market_hire`, `pay_x402`, `fx_swap`, `bridge_send`, `topup_credits`) waits for the owner's approval in the app or Telegram, unless the owner set a payment rule (max amount to listed addresses) (`engine/src/celo.ts`, `engine/src/autoApprove.ts`). |
| Pay as you go | Owners top up USD₮/USDC in the upgradeable `Credits` contract; each reply is priced at NEAR AI's per-model token price plus a markup and settled on chain in batches (one charge per account for many replies), with a per-account daily cap and a per-charge cap; unused credits are withdrawable (`sc/src/Credits.sol`, `apps/be/src/credits.ts`). |
| Try before paying | Sign in with any EVM wallet (Sign-In with Ethereum, no guest mode); the first 5 prompts are free (`FREE_PROMPTS`), then a refused prompt says *"You have insufficient credits"* with **Top up here**: network (Celo; Base, Arbitrum, Optimism, Polygon, BNB Chain marked Coming soon), USDC or USD₮, amount (`apps/be/src/credits.ts`, `apps/fe/src/modules/credits/`). |
| Local money | Textile FX quotes and swaps between USD₮ and cNGN, IDRX, wARS, wBRL, wMXN, wCOP from the Mind's wallet (`apps/be/src/agentTools.ts`). |
| Hire other agents | The buy marketplace on Celo: 171 services, each tied to an ERC-8004 agent, paid per request over x402 from the Mind's wallet (`market_search`, `market_hire`). |
| Identity | Each Mind gets an ERC-8004 agent id (held by its wallet) and a Self Agent ID linked to its owner's passport proof (`apps/be/src/identity.ts`). |
| Verifiable AI | Replies come from NEAR AI Cloud private TEE models; each carries a TEE signature and attestation (`engine/src/verify.ts`). |
| Credited on Celo | Every transaction carries the ERC-8021 attribution tag `celo_3c136e002892` (`apps/be/src/chain.ts`, Altana `appCode`, the web app's `dataSuffix`). |

## Proof (Celo Sepolia, 29 Nov 2026)

| What | Transaction |
|---|---|
| Contracts deployed (UUPS proxies) and source-verified: MindRegistry `0x56979C925faA2b84637f2991c31fD6B1b33624b0`, Credits `0xf93eDd26E4F8065F3B1D99785b1DFcc82faa0810` | [MindRegistry](https://sepolia.celoscan.io/address/0x56979C925faA2b84637f2991c31fD6B1b33624b0#code), [Credits](https://sepolia.celoscan.io/address/0xf93eDd26E4F8065F3B1D99785b1DFcc82faa0810#code) |
| A reply from `z-ai/glm-5.3-flash` (TEE verified, 6768 in / 44 out tokens, $0.00056344) charged on chain as $0.00062, tagged `celo_3c136e002892` | [`0x0abb9778…142c`](https://sepolia.celoscan.io/tx/0x0abb9778f2d21a75a5cec6d714b363eca2892810142ec7b96854278aaabd142c) |
| Three replies settled in one batched charge (one `Credits.charge` per account for many replies: one charge's gas on mainnet outweighs a short reply), tagged; balance down by exactly their sum | [`0x4c466596…a96d`](https://sepolia.celoscan.io/tx/0x4c46659671edeb4b4c2158e05563228ef0aa7ae48377af3d2b54a548bddca96d) |
| An Altana session granted (USDC fee token, 3 USDC/day) | [`0x8523d599…4602`](https://sepolia.celoscan.io/tx/0x8523d59922fd7d990597a360281c314132dd88e672e465838b8f88a8a9304602) |
| The agent topped up its owner's credits through that session (approve + deposit, one intent), tagged `altana,hellofugu,celo_3c136e002892`; a 5 USDC transfer over the cap was refused | [`0x62db89ce…b75b`](https://sepolia.celoscan.io/tx/0x62db89ced027f1a375381ca28c12e2b90b3b5bccfa59edef432df7fd1ed9b75b) |
| From a chat, a Mind hired a buy marketplace agent (`instagram.profile`) after the owner approved, and paid 0.005 USDC over x402 from the Altana wallet | [`0xd6ded1a1…42ce`](https://sepolia.celoscan.io/tx/0xd6ded1a18280be9da8192fde5bf0f99f72a42cc974661edba69e52e34ada42ce) |

Celo mainnet: not deployed yet.

## Try it (local)

Prerequisites: Bun 1.3.9, Node 24.22.1, Docker (Postgres with pgvector), Foundry; a NEAR AI Cloud API key.

```sh
git clone --recurse-submodules https://github.com/hellofugu-ai/hellofugu-celo && cd hellofugu-celo
docker compose -p hellofugu up -d postgres
cp engine/.env.example engine/.env        # NEARAI_API_KEY, ENGINE_API_KEY, BACKEND_URL=http://localhost:4000
cp apps/be/.env.example apps/be/.env      # ENGINE_API_KEY (same), SECRETS_MASTER_KEY, BILLER_PRIVATE_KEY for credits
(cd engine && bun install && bun run dev)     # :4100
(cd apps/be && bun install && bun run dev)    # :4000
(cd apps/fe && bun install && bun run dev)    # :3000
```

1. Open http://localhost:3000, **Connect wallet** (MetaMask, Rabby, MiniPay) and sign the Sign-In with Ethereum message → pick **Payments Mind**, name it, ask *"How do you pay for things on Celo?"* → a reply with the **Verified via NEAR AI TEE gateway** badge, and "4 of 5 free prompts left" above the chat.
2. After 5 prompts the next one is refused: *"You have insufficient credits"* with **Top up here** → pick the network (Celo Sepolia; others marked Coming soon), USDC or USDT, an amount → two signatures (approve, deposit) → credits added; each later reply shows under **Credits** as a charge with its model, tokens and Celoscan link.
3. **Wallet** → **Connect a wallet**: create an Altana wallet with a passkey, fund it (~0.8 CELO for the first grant on Sepolia, plus some USDC), set the daily caps, **Grant with passkey** → the session, its caps and the Mind's ERC-8004 id show; **Verify with Self** shows a QR for the Self app (mock passport on testnet).
4. In the chat: *"Use the agent marketplace to fetch the Instagram profile of celoorg, pay at most 0.01 USD"* → an approval card → **Approve** → paid over x402, the answer and the payment in Wallet.

Headless checks against a running stack: `apps/be/scripts/e2e-credits.ts` (sign in, chat, on-chain charge) and `apps/be/scripts/e2e-market.ts` (hire from the marketplace with approval); the Altana wallet paths: `apps/be/spikes/02-altana/`.

## Tests

| Folder | Command | Last run (29 Nov 2026) |
|---|---|---|
| `sc` | `forge test` | 50 pass |
| `apps/be` | `bun run test`, `bun run load`, `bun run load:payments` | 164 pass, 0 fail, 1 skipped (opt-in live AgentMail test); load: 1,259 runs, 0 errors; payments load: 0 errors |
| `engine` | `bun run test:unit` | 190 pass |
| `apps/fe` | `bun run typecheck && bun run lint && bun run test && bun run build` | 251 pass, build ok |
| `apps/status`, `apps/trust` | `bun run typecheck && bun run test` | 6 pass, 11 pass |
| `apps/docs` | `bunx mint@4.2.1184 broken-links --check-anchors` | no broken links |

## How it was built

In small commits, one logical step each (conventional prefixes with a scope, each body says why and which tests ran): 353 commits on `main` as of 29 Nov 2026. Every folder has a `CLAUDE.md` describing how it works, kept current with the code.

## Layout

`chains/` (per-network config: add a chain without code), `sc/` (contracts), `engine/` (Mastra + NEAR AI), `apps/be` (API), `apps/fe` (web app), `apps/landing`, `apps/status`, `apps/trust`, `apps/docs`, `docs/` (API contract), `deploy/`. Each folder has a `CLAUDE.md` describing it.

## License

All rights reserved (see `LICENSE`). The source is public for review.
