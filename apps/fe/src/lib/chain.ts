// The active chain, read once from the backend (`GET /v1/chain`, built from chains/chains.json and our deployment),
// so the web app never hard-codes a network: switching to another chain is a backend setting.
import { defineChain, type Address, type Chain, type Hex } from "viem"
import { api } from "@/lib/api"

export type Stablecoin = { symbol: string; address: Address; decimals: number; currency: string }

export type ChainInfo = {
  key: string
  chainId: number
  name: string
  testnet: boolean
  rpcUrl: string
  explorer: string
  nativeSymbol: string
  /** The native coin's ERC-20 address (Celo's CELO token), or null where the chain has none. */
  nativeToken: Address | null
  faucet: string | null
  stablecoins: Stablecoin[]
  contracts: { mindRegistry: Address; credits: Address } | null
  creditTokens: Address[]
  altana: { network: string; keyStore: Address; explorer: string } | null
  erc8004: { identityRegistry: Address; reputationRegistry: Address; scan: string; scanSlug: string | null } | null
  self: { network: "testnet" | "mainnet"; agentRegistry: Address } | null
  features: { x402: boolean; textile: boolean; bridge: boolean; bridgeQuote: boolean; marketplace: boolean; erc8183: boolean; altana: boolean; self: boolean }
  attribution: { codes: string[]; dataSuffix: Hex | null }
}

export const chainApi = { get: () => api<{ chain: ChainInfo }>("/chain").then((r) => r.chain) }

/** The viem chain for wagmi and Altana. */
export function viemChainOf(info: ChainInfo): Chain {
  return defineChain({
    id: info.chainId,
    name: info.name,
    nativeCurrency: { name: info.nativeSymbol, symbol: info.nativeSymbol, decimals: 18 },
    rpcUrls: { default: { http: [info.rpcUrl] } },
    blockExplorers: { default: { name: "Explorer", url: info.explorer } },
    testnet: info.testnet,
  })
}

export const explorerTx = (info: ChainInfo, hash: string) => `${info.explorer}/tx/${hash}`
export const explorerAddress = (info: ChainInfo, address: string) => `${info.explorer}/address/${address}`
export const creditTokensOf = (info: ChainInfo) =>
  info.stablecoins.filter((t) => info.creditTokens.some((a) => a.toLowerCase() === t.address.toLowerCase()))
