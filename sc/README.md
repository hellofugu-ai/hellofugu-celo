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

Not deployed yet.
