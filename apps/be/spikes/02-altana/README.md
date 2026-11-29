# Spike 02: Altana smart agentic wallet on Celo Sepolia

Proves, against the live Altana testnet relay and Celo Sepolia, every wallet path the product uses. Run 29 Nov 2026.
The admin key here is a throwaway private key; in the product the admin is the owner's passkey (browser).

| Script | What it proves | Result |
|---|---|---|
| `spike.ts` | Create a wallet, quote and grant a session (USD₮ cap, call allowlist, expiry, `register: false`) | Granted, tx `0x95aa0230…0ce0`. The first action needs ~0.766 CELO on Sepolia: 0.189 CELO KeyStore registration of the admin key (always, even with `register: false`) plus the relay fee. A session limited to stablecoins could not pay the relay fee without `feeToken`. |
| `spike2.ts` | Session with `feeToken: USDC` and a 3 USDC/day cap; the agent tops up the owner's credits (approve + `Credits.deposit`, one intent); a 5 USDC transfer over the cap | Grant `0x8523d599…4602`; top-up CONFIRMED `0x62db89ce…b75b`, attribution `altana,hellofugu,celo_3c136e002892`; over-cap transfer refused: "This session key's spending limit does not cover this in USDC". |
| `spike3.ts` | Session with `x402Tokens: [USDC]`; `fetchWithX402` against buy's gateway (sandbox offer on Celo Sepolia) | Grant `0x8644e223…20ff`; payment refused by the gateway: `verify_payment_failed: no_matching_requirements` (Altana signs x402 v2). Also with `chainId: 11142220` and `preferRail: 'eip3009'`. |
| `spike3b.ts` | The same requirement signed by hand with `signX402Payment(…, { x402Version: 1 })`, sent as `X-PAYMENT` | `instagram.profile` paid 0.005 USDC, HTTP 200, settlement tx `0xd3cd6dc3…a7e6`, payer the Altana wallet. v2 by hand: still `no_matching_requirements`. |

Consequences in the code: `feeToken` = the chain's dollar stablecoins on grant (FE `altana.ts`) and on every `execute` (backend `agentWallet.ts`); x402 is signed in the seller's version (`signX402` in `agentWallet.ts`, v1 preferred in `agentTools.ts`).

Run: `node --env-file=../../.env --import tsx spike.ts <stateFile>` (state file outside the repo, mode 600; `FUNDER_KEY` funds the wallet). Not covered: passkey admin (browser only), mainnet, Textile swaps and LI.FI sends (mainnet only).
