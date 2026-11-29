// The active EVM network, read once from chains/chains.json (repo root) and sc/deployments/<chainId>.json.
// Nothing chain-specific is hard-coded elsewhere: to run on another chain, add it to chains.json, deploy the
// contracts there, and set CHAIN. Every transaction the backend sends goes through `walletFor`, which appends
// the hackathon's ERC-8021 attribution tag on chains that count it (mainnet), so no call site can forget it.
import { readFileSync, existsSync } from 'node:fs'
import { createPublicClient, createWalletClient, defineChain, http, type Abi, type Address, type Hex, type PublicClient } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { toDataSuffix } from '@celo/attribution-tags'

const root = new URL('../../../', import.meta.url)

export type Stablecoin = { symbol: string; address: Address; decimals: number; currency: string; x402: { name: string; version: string; method: string } | null }

type ChainEntry = {
  chainId: number
  name: string
  testnet: boolean
  rpcUrl: string
  explorer: string
  nativeSymbol: string
  // The native coin's ERC-20 interface, where the chain has one (Celo): transfers through it carry the attribution
  // suffix in the token's calldata, which an EIP-7702 account (Altana) would refuse on a plain native transfer.
  nativeToken?: Address | null
  faucet: string | null
  attributionRequired: boolean
  stablecoins: Record<string, Omit<Stablecoin, 'symbol'>>
  altana: { network: string; keyStore: Address; explorer: string } | null
  erc8004: { identityRegistry: Address; reputationRegistry: Address; scan: string; scanSlug: string | null } | null
  self: { network: 'testnet' | 'mainnet'; agentRegistry: Address } | null
  x402: { facilitatorUrl: string; network: string } | null
  textile: { apiUrl: string; reactor: Address; quoteToken: string; corridors: string[] } | null
  bridge: { provider: string; apiUrl: string; contract: Address | null; quoteFrom?: string } | null
  marketplace: { provider: string; catalogUrl: string; sandbox?: boolean } | null
  erc8183: Record<string, Address> | null
}

type Deployment = { chainId: number; mindRegistry: Address; credits: Address; biller: Address; creditTokens: Address[] }

export type ChainConfig = ChainEntry & {
  key: string
  stablecoinList: Stablecoin[]
  contracts: Deployment | null
}

export function loadChain(key = process.env.CHAIN || 'celo-sepolia'): ChainConfig {
  const all = JSON.parse(readFileSync(new URL('chains/chains.json', root), 'utf8')) as { chains: Record<string, ChainEntry> }
  const entry = all.chains[key]
  if (!entry) throw new Error(`CHAIN=${key} is not in chains/chains.json (known: ${Object.keys(all.chains).join(', ')})`)
  const file = new URL(`sc/deployments/${entry.chainId}.json`, root)
  const contracts = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Deployment) : null
  const stablecoinList = Object.entries(entry.stablecoins).map(([symbol, s]) => ({ symbol, ...s }))
  return { ...entry, key, stablecoinList, contracts }
}

export const chain = loadChain()

export const viemChain = defineChain({
  id: chain.chainId,
  name: chain.name,
  nativeCurrency: { name: chain.nativeSymbol, symbol: chain.nativeSymbol, decimals: 18 },
  rpcUrls: { default: { http: [process.env.RPC_URL || chain.rpcUrl] } },
  blockExplorers: { default: { name: 'Explorer', url: chain.explorer } },
  testnet: chain.testnet,
})

export const abi = {
  credits: JSON.parse(readFileSync(new URL('chains/abi/Credits.json', root), 'utf8')) as Abi,
  mindRegistry: JSON.parse(readFileSync(new URL('chains/abi/MindRegistry.json', root), 'utf8')) as Abi,
}

// Swappable for tests (a fake chain) the same way the old NEAR provider was.
let publicClient: PublicClient = createPublicClient({ chain: viemChain, transport: http() }) as PublicClient
export const rpc = () => publicClient
export const setRpc = (c: PublicClient) => { publicClient = c }

/** The hackathon attribution codes (ATTRIBUTION_TAG, comma-separated allowed). Empty: no tag. */
export const attributionCodes = (process.env.ATTRIBUTION_TAG ?? '').split(',').map((c) => c.trim()).filter(Boolean)

/** Bytes to append to calldata. Testnet transactions are tagged too, so the wiring is exercised before mainnet. */
export const dataSuffix: Hex | undefined = attributionCodes.length ? (toDataSuffix(attributionCodes) as Hex) : undefined

/** A wallet client for a backend-held key. Every sendTransaction / writeContract on it carries the tag. */
export function walletFor(privateKey: Hex) {
  if (chain.attributionRequired && !dataSuffix) throw new Error(`ATTRIBUTION_TAG must be set on ${chain.name}: untagged transactions are never credited`)
  const account = privateKeyToAccount(privateKey)
  return createWalletClient({ account, chain: viemChain, transport: http(), ...(dataSuffix ? { dataSuffix } : {}) })
}

export const explorerTx = (hash: string) => `${chain.explorer}/tx/${hash}`
export const explorerAddress = (address: string) => `${chain.explorer}/address/${address}`

export function stablecoin(symbolOrAddress: string): Stablecoin | undefined {
  const s = symbolOrAddress.toLowerCase()
  return chain.stablecoinList.find((t) => t.symbol.toLowerCase() === s || t.address.toLowerCase() === s)
}

/** What the web app needs to know about the active chain (GET /v1/chain). No secrets. */
export function publicChainInfo() {
  return {
    key: chain.key,
    chainId: chain.chainId,
    name: chain.name,
    testnet: chain.testnet,
    rpcUrl: chain.rpcUrl,
    explorer: chain.explorer,
    nativeSymbol: chain.nativeSymbol,
    nativeToken: chain.nativeToken ?? null,
    faucet: chain.faucet,
    stablecoins: chain.stablecoinList,
    contracts: chain.contracts ? { mindRegistry: chain.contracts.mindRegistry, credits: chain.contracts.credits } : null,
    creditTokens: chain.contracts?.creditTokens ?? [],
    altana: chain.altana,
    erc8004: chain.erc8004,
    self: chain.self,
    features: { x402: !!chain.x402, textile: !!chain.textile, bridge: !!chain.bridge?.contract, bridgeQuote: !!chain.bridge, marketplace: !!chain.marketplace, erc8183: !!chain.erc8183, altana: !!chain.altana, self: !!chain.self },
    attribution: { codes: attributionCodes, dataSuffix: dataSuffix ?? null },
  }
}
