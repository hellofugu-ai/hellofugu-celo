# chains/

One place for everything that differs per network, so HelloFugu can run on another EVM chain (BNB, Base, …)
by adding data, not code.

| File | What |
|---|---|
| `chains.json` | Per network: chain id, RPC, explorer, accepted stablecoins (address, decimals, x402 signing domain), Altana, ERC-8004, Self Agent ID, x402 facilitator, Textile FX and bridge settings. A feature a chain lacks is `null`; the product hides it. |
| `abi/` | ABIs of our contracts (`MindRegistry`, `Credits`), written by `sc/script/export-abi.sh`. |
| `../sc/deployments/<chainId>.json` | Our contract addresses on that chain, written by `sc/script/Deploy.s.sol`. |

The backend and the engine read these files at start (`CHAIN=<key>`, default `celo-sepolia`); the web app gets the
active chain from `GET /v1/chain`.

## Adding a chain

1. Add an entry to `chains.json` (check every address has code: `cast code <addr> --rpc-url <rpc>`).
2. Add its RPC and Etherscan entries to `sc/foundry.toml`, then deploy: `forge script script/Deploy.s.sol --rpc-url <key> --broadcast --verify`.
3. Set `CHAIN=<key>` for the backend and engine.

Every address in `chains.json` was checked to have contract code on 29 Nov 2026.
