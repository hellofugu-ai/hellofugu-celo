# HelloFugu

AI agents ("Minds") that do real jobs with money on **Celo**: they pay in stablecoins, convert local currencies on Textile FX, bridge, and hire other agents per request over x402, always from their owner's own **Altana** smart agentic wallet and inside limits the chain enforces. Each reply runs on a **NEAR AI Cloud private TEE** model and is verifiable. Owners pay **as they go** from prepaid credits.

Built for Loops House **Agents Open for Business** (Celo). Tracks: Stablecoin Corridors (Textile FX), Altana Smart Agentic Wallets, Self Agent ID.

## Celo mainnet (deployed 7 Dec 2026)

The contracts are live on Celo mainnet (chain 42220), deployed with the same scripts as on Sepolia (UUPS proxies, OpenZeppelin Upgrades checks):

| Contract | Address |
|---|---|
| Credits (proxy) | [`0x0Da7dBe928a9eb7b4d2D3652949FFD495B9A9c49`](https://celoscan.io/address/0x0Da7dBe928a9eb7b4d2D3652949FFD495B9A9c49) |
| Credits implementation (source verified) | [`0xE9aFfC39B9FDc19aDA63C7D85Ed549500dA3568E`](https://celoscan.io/address/0xE9aFfC39B9FDc19aDA63C7D85Ed549500dA3568E#code) |
| MindRegistry (proxy) | [`0x76D244A28a99c835E36FAA578d2a07722E357D41`](https://celoscan.io/address/0x76D244A28a99c835E36FAA578d2a07722E357D41) |
| MindRegistry implementation | [`0xbe4dd1f7B26CD1c42cCE5D19E66250b662Aa5d29`](https://celoscan.io/address/0xbe4dd1f7B26CD1c42cCE5D19E66250b662Aa5d29) |

Read back on chain after the deploy: the hosted backend's biller `0x71Ba1dDae739e26655C667CAB034aaa71448fD25` holds `BILLER_ROLE`, the credit tokens are USD₮ and USDC, version 0.1.0. Record: `sc/deployments/42220.json`, `sc/broadcast/Deploy.s.sol/42220/`. Every transaction the product sends on mainnet carries the ERC-8021 tag `celo_3c136e002892` (the backend refuses to start on mainnet without it).

In progress on mainnet (this table is filled in as each lands):

| What | Status |
|---|---|
| Hosted backend on `CHAIN=celo` | live (`https://api-fugu.jameshub.fun/v1/chain` answers chain 42220 with the contracts above) |
| Mind agent wallet (Altana) on mainnet | `0xf9EFfc6322bc7b973bB38CCEdE6B7EAC94Fac67D`, active on Celo mainnet with the owner's passkey as super admin, on Altana's mainnet account implementation (the relay quotes it) |
| ERC-8004 agent id on mainnet (registered from that wallet) | **agent #10338**, held by `0xf9EF…C67d`: [`0xcd5a6f01…0129`](https://celoscan.io/tx/0xcd5a6f01debafe72124de19416952bff52a828b5007c93c320e32db2dee50129) |
| First tagged transactions (`celo_3c136e002892`) | the registration above carries the tag at the end of its calldata |
| Mind session granted from the web app (passkey; 10 USD₮ / USDC / USAT a day, contract allowlist, 30 days) | [`0x17a57f4f…3c9a`](https://celoscan.io/tx/0x17a57f4f5832e1a6b47b788d3dabe4b789a6a7b4e6293bd8c411985abe7e3c9a) |
| Self Agent ID **#302** (linked to the owner's real passport proof, `hasHumanProof` true) | Self registry `0xaC3DF9ABf80d0F5c020C06B04Cced27763355944` |
| From a chat, the Mind topped up its owner's credits (0.01 USDC) through its session after the owner approved; tagged `altana,celo_3c136e002892` | [`0x1398f84d…0a6e`](https://celoscan.io/tx/0x1398f84d47d0cf51ab8b0345c9ce4295133d1f54f201df8014e26297bc540a6e) |
| Verified agent payment: the Mind, signing as Self agent #302, bought a live Textile FX price from `POST /v1/x402/fx-quote` for 0.01 USDC over x402, settled by Celo's facilitator to the x402 PayTo `0x6C96…337d` | [`0xb22680e0…ab23`](https://celoscan.io/tx/0xb22680e054bd6e2d0a007c4e33f3197f0f7c53882b08d23251c13d640cc0ab23) |
| The Mind sent 1.08 USDC back to its owner after approval, tagged | [`0x41bf30d1…1aca`](https://celoscan.io/tx/0x41bf30d1b4b632d52efadf9cd8f9b9ec105de0fa87e6c057fd3ac0b685361aca) |

Why mainnet came late: the agent wallet was first made on Celo Sepolia, and an Altana passkey wallet is only provisioned on the chains it is created on, so funds sent to it on mainnet were stranded. We recovered them without the SDK's discarded key, brought the wallet onto Altana's mainnet relay, and are reporting the issue to Altana privately.

The proofs below and the demo video are from Celo Sepolia (agent #1219 there).

## Live (Celo Sepolia, testnet, no real money)

| What | Where |
|---|---|
| Web app | https://hellofugu-app.vercel.app |
| Landing page | https://hellofugu-landing.vercel.app |
| Status | https://hellofugu-status.vercel.app |
| Trust Center (each safety claim linked to its proof) | https://hellofugu-trust.vercel.app |
| API (engine, backend, Postgres on a VPS, named Cloudflare Tunnel) | https://api-fugu.jameshub.fun/v1/health |

The web app calls the API through its own origin (`/api/v1`, forwarded by Vercel), so the session cookie stays first-party. Deployed 7 Dec 2026 from `main`.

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

## Proof (Celo Sepolia, 29–30 Nov 2026)

| What | Transaction |
|---|---|
| Contracts deployed (UUPS proxies) and source-verified: MindRegistry `0x56979C925faA2b84637f2991c31fD6B1b33624b0`, Credits `0xf93eDd26E4F8065F3B1D99785b1DFcc82faa0810` | [MindRegistry](https://sepolia.celoscan.io/address/0x56979C925faA2b84637f2991c31fD6B1b33624b0#code), [Credits](https://sepolia.celoscan.io/address/0xf93eDd26E4F8065F3B1D99785b1DFcc82faa0810#code) |
| A reply from `z-ai/glm-5.3-flash` (TEE verified, 6768 in / 44 out tokens, $0.00056344) charged on chain as $0.00062, tagged `celo_3c136e002892` | [`0x0abb9778…142c`](https://sepolia.celoscan.io/tx/0x0abb9778f2d21a75a5cec6d714b363eca2892810142ec7b96854278aaabd142c) |
| Three replies settled in one batched charge (one `Credits.charge` per account for many replies: one charge's gas on mainnet outweighs a short reply), tagged; balance down by exactly their sum | [`0x4c466596…a96d`](https://sepolia.celoscan.io/tx/0x4c46659671edeb4b4c2158e05563228ef0aa7ae48377af3d2b54a548bddca96d) |
| An Altana session granted (USDC fee token, 3 USDC/day) | [`0x8523d599…4602`](https://sepolia.celoscan.io/tx/0x8523d59922fd7d990597a360281c314132dd88e672e465838b8f88a8a9304602) |
| The agent topped up its owner's credits through that session (approve + deposit, one intent), tagged `altana,hellofugu,celo_3c136e002892`; a 5 USDC transfer over the cap was refused | [`0x62db89ce…b75b`](https://sepolia.celoscan.io/tx/0x62db89ced027f1a375381ca28c12e2b90b3b5bccfa59edef432df7fd1ed9b75b) |
| From the web app with the owner's passkey: an Altana wallet funded with "Send from your wallet" and a session granted with the KeyStore record (2 × 0.189 CELO registrations, 0.52 USDC relay fee) | [`0xd6e46271…e5c1`](https://sepolia.celoscan.io/tx/0xd6e46271977c80b58f3ff0b834a27231e0f4d4de743d6c3a1dee2b68a8f0e5c1) |
| The Mind's ERC-8004 identity registered from that wallet (agent #1219, held by the Altana wallet) | [`0x1fdc8fd1…9d28`](https://sepolia.celoscan.io/tx/0x1fdc8fd18b678a62b8b8df209135dd0ba54d4dc590838bf757c3f82984b99d28) |
| The Mind's Self Agent ID (#107, linked mode, mock passport, NFT held by the owner) | [`0x51cc02d4…deeb`](https://sepolia.celoscan.io/tx/0x51cc02d46dbb759599067282deb5ec12dea08f047b9787d0838dbb84d8e9deeb) |
| Verified agent payment (3 Dec): the Mind, signing as Self Agent #107, buys a Textile FX price from `POST /v1/x402/fx-quote` (only Self-verified agents served, `apps/be/src/x402Sell.ts`); 0.01 USDC over x402 from its Altana wallet to the payout address, settled by Celo's facilitator | [`0x40d8d753…99ba`](https://sepolia.celoscan.io/tx/0x40d8d7538889ba7c4bcf0377916f7aaec618cf263b086d9ade659d1107e199ba) |
| From a chat, a Mind hired a buy marketplace agent (`instagram.profile`) after the owner approved, and paid 0.005 USDC over x402 from the Altana wallet | [`0xd6ded1a1…42ce`](https://sepolia.celoscan.io/tx/0xd6ded1a18280be9da8192fde5bf0f99f72a42cc974661edba69e52e34ada42ce) |

## Status: testnet first, then Celo mainnet

**Today everything runs on Celo Sepolia (testnet, no real money).** Celo mainnet is deployed only after the whole team has tested the product end to end on testnet and every check below passes; the hackathon is scored on mainnet, so mainnet gets the version that passed.

Team test on testnet (each person reports what passed and what broke, with screenshots or tx links):

| Who | What |
|---|---|
| James | Composio set up for the hosted build (project key, auth configs, callback origin) and every connector connecting; the Celo build deployed to its own server and domain (never the BNB entry's box or names); Telegram webhooks on the server |
| Ancung | The web app from a fresh wallet: sign-in, 5 free prompts, insufficient credits, top-up (USDC and USDT), Connect a wallet (fund, grant), ERC-8004 registration, Verify with Self; every skill and connector (Gmail, Calendar, Meet, Docs, Sheets, Drive, Notion, Outlook, Slack, Zoom) and Telegram, including approvals there; writes down what each one does in plain words |
| Nabil | Logo, characters, landing and the demo video, recorded on the Celo deploy |
| Axel | Contracts, wallet and identity flows, Textile FX proof, then the mainnet release |

Then, with Axel's approval: deploy `Credits` and `MindRegistry` to Celo mainnet (UUPS proxies, verified), switch `CHAIN=celo`, register the Mind's ERC-8004 identity on mainnet, Self Agent ID with a real passport (mock passports work on testnet only), and send the first tagged mainnet transactions.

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

1. Open http://localhost:3000 (or the live web app above), **Connect wallet** (MetaMask, Rabby, MiniPay) and sign the Sign-In with Ethereum message → pick **Payments Mind**, name it, ask *"How do you pay for things on Celo?"* → a reply with the **Verified via NEAR AI TEE gateway** badge, and "4 of 5 free prompts left" above the chat.
2. After 5 prompts the next one is refused: *"You have insufficient credits"* with **Top up here** → pick the network (Celo Sepolia; others marked Coming soon), USDC or USDT, an amount → two signatures (approve, deposit) → credits added; each later reply shows under **Credits** as a charge with its model, tokens and Celoscan link.
3. **Wallet** → **Connect a wallet**: create an Altana wallet with a passkey; **Send from your wallet** funds it from the wallet you signed in with, a stablecoin first (the relay fee is paid in one), then the CELO the quote names (a first grant with the KeyStore record: about 0.38 CELO + 1 USDC quoted, less spent); set the daily caps per asset, **Grant with passkey** → the session and its caps show.
4. **Register its identity** (next in the dialog, or **Register now** on Wallet): the ERC-8004 record is stored on chain, so it costs a relay fee (about 0.4–0.8 USDC on Sepolia); the app asks for what is missing, then one passkey approval → "ERC-8004 agent #…". **Verify with Self** → scan the QR with the Self app (on testnet a mock passport: Settings, Manage ID documents, Generate Mock Document, aged 18+ and not on the OFAC list) → "Self Agent ID #…".
5. In the chat: *"Use the agent marketplace to fetch the Instagram profile of celoorg, pay at most 0.01 USD"* → an approval card → **Approve** → paid over x402, the answer and the payment in Wallet.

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

In small commits, one logical step each (conventional prefixes with a scope, each body says why and which tests ran): 367 commits on `main` as of 30 Nov 2026. Every folder has a `CLAUDE.md` describing how it works, kept current with the code.

## Layout

`chains/` (per-network config: add a chain without code), `sc/` (contracts), `engine/` (Mastra + NEAR AI), `apps/be` (API), `apps/fe` (web app), `apps/landing`, `apps/status`, `apps/trust`, `apps/docs`, `docs/` (API contract), `deploy/`. Each folder has a `CLAUDE.md` describing it.

## License

All rights reserved (see `LICENSE`). The source is public for review.
