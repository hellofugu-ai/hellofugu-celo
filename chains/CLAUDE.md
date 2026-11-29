# CLAUDE.md — chains/

The one place for everything that differs per network. Owner: Axel. Root rules in `/CLAUDE.md` apply.

**Update this file and `README.md` whenever an entry, a field or a consumer changes.**

## Files

- `chains.json`: one entry per network key (`celo-sepolia`, `celo`). Fields: `chainId`, `rpcUrl`, `explorer`, `nativeSymbol`, `nativeToken` (the native coin's ERC-20 address where the chain has one: Celo's CELO token `0x471E…a438`, checked on both networks 29 Nov 2026; the web app sends CELO through it so the attribution suffix rides in the token's calldata, since an Altana EIP-7702 account reverts a plain native transfer that carries data), `faucet`, `attributionRequired`, `stablecoins` (address, decimals, currency, x402 signing domain), `altana`, `erc8004` (+ `scanSlug` for 8004scan, null where 8004scan has no listing we could confirm), `self`, `x402`, `textile`, `bridge` (LI.FI; `contract` null = quote only), `marketplace` (buy catalog), `erc8183` (Altana job escrow: null on Celo, it exists only on BNB). A feature a chain lacks is `null`, and the product hides it.
- `abi/`: our contract ABIs, written by `sc/script/export-abi.sh`. Re-run it after any interface change.
- Our own addresses are not here: they are in `sc/deployments/<chainId>.json`, written by the deploy script.

## Consumers

- Backend: `apps/be/src/chain.ts` (`loadChain`, `CHAIN` env, default `celo-sepolia`; `publicChainInfo()` feeds `GET /v1/chain`).
- Engine: `engine/src/celo.ts` (`chain()`).
- Web app: reads `GET /v1/chain` at runtime (`apps/fe/src/lib/chain.ts`), never this file.
- Deploy: `deploy/deploy.sh` ships `chains/` and `sc/deployments/` with every release.

## Rules

- Every address must have contract code on its chain before it goes in (`cast code <addr> --rpc-url <rpc>`). All current addresses were checked on 29 Nov 2026.
- Never guess an address or a URL pattern from a truncated note: copy it from the official source and say which in the commit.
- Adding a chain: entry here, RPC and Etherscan entries in `sc/foundry.toml`, deploy with `sc/script/Deploy.s.sol`, set `CHAIN`.
