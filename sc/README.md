# HelloFugu contracts (`sc/`)

Solidity contracts on Celo, built with Foundry and OpenZeppelin 5.7 (upgradeable). Both are UUPS proxies with
ERC-7201 namespaced storage, and every deploy and upgrade goes through `openzeppelin-foundry-upgrades`, which
checks upgrade safety and storage layout before anything is sent.

| Contract | What it does |
|---|---|
| `MindRegistry` | Mind ↔ owner ↔ wallet (the Mind's Altana smart agentic wallet) ↔ skills, plus the Mind's ERC-8004 agent id and Self Agent ID. A priced skill is paid in an allowlisted stablecoin from the owner to the publisher on equip. No custody. |
| `Credits` | Prepaid pay-as-you-go balance (the OpenRouter model). Top up with a dollar stablecoin and get micro-USD credits (1e6 = $1). The engine's biller charges actual usage. Each account sets its own daily cap, every charge is capped per call, and unused credits can be withdrawn at any time, even while paused. |

## Credits: how money moves

1. **Top up.** `deposit(token, amount, account)` after an `approve`, from an EOA or an Altana wallet session.
   Or pay over x402 with `Credits` as the PayTo address; the biller then calls
   `creditExternal(account, token, amount, ref)`, which only succeeds if the contract holds that many tokens it
   has not accounted for yet (no unbacked credits), and each `ref` (settlement tx / payment id) works once.
2. **Use.** The engine meters each run (input, output and cached tokens × the model's price) and calls
   `charge(account, credits, ref)` or `chargeBatch`. A charge fails if it is over the balance, over the account's
   daily cap (`setDailyCap`, default `DEFAULT_DAILY_CAP`), over `maxChargePerCall`, or reuses a `ref`.
3. **Withdraw.** `withdraw(token, credits, to)` pays unused credits back in any token the contract holds a
   reserve of. Revenue goes to the treasury with `withdrawRevenue`.

Invariant (fuzz-tested): for each token, `reserve == its share of totalCredits + revenue`, and the contract's
token balance is at least the reserve.

Only dollar stablecoins are accepted. Local stablecoins (cNGN, IDRX, wBRL, …) are converted to USD₮ on Textile FX
before topping up.

## Commands

```sh
forge build
forge test            # unit + fuzz tests
forge fmt --check
```

Upgrade-safety validation runs `npx @openzeppelin/upgrades-core` (needs Node and `ffi = true`, already set).
If it complains about duplicate contracts, run `forge clean` first.

### Deploy (Celo Sepolia first)

```sh
cp .env.example .env   # fill PRIVATE_KEY, BILLER, CREDIT_TOKENS, ETHERSCAN_API_KEY
source .env
forge clean
forge script script/Deploy.s.sol --rpc-url celo_sepolia --broadcast --verify
```

Addresses land in `deployments/<chainId>.json`, and the broadcast record in `broadcast/`. `--verify` verifies
the implementations and proxies on Celoscan through the Etherscan v2 API (one key covers 42220 and 11142220).
To verify by hand:

```sh
forge verify-contract <impl> src/Credits.sol:Credits --chain celo_sepolia --watch
```

### Upgrade

```sh
PROXY=<proxy> CONTRACT=CreditsV2.sol REFERENCE=Credits.sol \
  forge script script/Upgrade.s.sol --rpc-url celo_sepolia --broadcast --verify
```

## Networks

| Network | Chain id | RPC | Explorer |
|---|---|---|---|
| Celo Sepolia | 11142220 | https://forno.celo-sepolia.celo-testnet.org | https://sepolia.celoscan.io |
| Celo mainnet | 42220 | https://forno.celo.org | https://celoscan.io |

## Deployed

### Celo Sepolia (11142220), v0.1.0, 29 Nov 2026, all four source-verified on Celoscan

| Contract | Proxy | Implementation |
|---|---|---|
| MindRegistry | [`0x56979C925faA2b84637f2991c31fD6B1b33624b0`](https://sepolia.celoscan.io/address/0x56979C925faA2b84637f2991c31fD6B1b33624b0#code) | [`0x6CEaf0D037e628d8c08e1462f628BDE4dA633813`](https://sepolia.celoscan.io/address/0x6CEaf0D037e628d8c08e1462f628BDE4dA633813#code) |
| Credits | [`0xf93eDd26E4F8065F3B1D99785b1DFcc82faa0810`](https://sepolia.celoscan.io/address/0xf93eDd26E4F8065F3B1D99785b1DFcc82faa0810#code) | [`0x9E2dbB4930607e58401c3F55cBE2e0819A8A0523`](https://sepolia.celoscan.io/address/0x9E2dbB4930607e58401c3F55cBE2e0819A8A0523#code) |

- Admin / treasury: `0x56A2950ddE6B1040d1DCC4b4C4Fc314Bd56eFB0E` (deployer). Billers (`BILLER_ROLE`): `0x5fe6Bac0232EC3307F0EE5876840e81334039bd2` (local development, set at deploy) and `0x71Ba1dDae739e26655C667CAB034aaa71448fD25` (the hosted backend on James's VPS, `grantRole` on 4 Dec 2026, tx `0x9c76a6953d3649cb47d99da40973c4050fabc370fe1883d7175675bebfd435b1`). Revoke `0x5fe6…` once the team test is over.
- Accepted top-up tokens: USD₮ `0xd077A400968890Eacc75cdc901F0356c943e4fDb`, USDC `0x01C5C0122039549AD1493B8220cABEdD739BC44E` (both 6 decimals).
- Limits: $20/day default cap per account, $2 max per charge.
- Full record: `deployments/11142220.json` and `broadcast/Deploy.s.sol/11142220/`.

Celo mainnet (7 Dec 2026): MindRegistry `0x76D244A28a99c835E36FAA578d2a07722E357D41`, Credits `0x0Da7dBe928a9eb7b4d2D3652949FFD495B9A9c49`, biller `0x71Ba1dDae739e26655C667CAB034aaa71448fD25`; record in `deployments/42220.json` and `broadcast/Deploy.s.sol/42220/`.
