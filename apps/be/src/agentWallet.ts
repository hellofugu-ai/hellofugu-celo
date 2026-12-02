// The Mind's wallet behind one small interface, so the rest of the backend never depends on a wallet vendor.
// Production: Altana smart agentic wallets (EIP-7702 accounts on Celo; a session key the owner granted acts within
// on-chain spend caps, a contract allowlist and an expiry; the Altana relay pays gas and charges the wallet).
// Tests swap in a fake with setAgentWalletProvider. Another chain only needs an entry in chains/chains.json.
import { createClient, deserializeSession, signerFromPrivateKey, signX402Payment, checkX402Approvals, accountHasKey, keyHashForSessionOrKey, networkByChainId, type Session, type SerializedSession, type X402Requirement } from '@altananetwork/sdk'
import type { Address, Hex } from 'viem'
import { attributionCodes, chain, rpc } from './chain.ts'

export type AgentCall = { to: Address; data: Hex; value?: bigint }
export type ExecuteOutcome = { status: 'sent'; txHash: Hex } | { status: 'failed' | 'limit_exceeded' | 'not_allowed'; message: string; txHash?: Hex }
export type TokenBalance = { symbol: string; address: Address; decimals: number; raw: bigint }
export type StoredSession = { serialized: SerializedSession; privateKey: Hex }

export interface AgentWalletProvider {
  /** Balances of the chain's stablecoins plus the native coin. */
  balances(address: Address): Promise<{ native: bigint; tokens: TokenBalance[] }>
  /** Sends calls from the wallet with the session key. Never throws for a refused or failed call: it says why. */
  execute(session: StoredSession, calls: AgentCall[]): Promise<ExecuteOutcome>
  /**
   * Signs a payment for one x402 requirement with the session key (an ERC-1271 envelope from the wallet), in the
   * protocol version the seller speaks. The backend sends the request itself (SSRF checks stay in one place).
   */
  signX402(session: StoredSession, requirement: Record<string, unknown>, x402Version: 1 | 2): Promise<string>
  /** True when the wallet's account holds this session key (granted and not revoked). */
  hasSessionKey(address: Address, publicKey: Hex): Promise<boolean>
}

const json = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x))

function network() {
  const n = chain.altana ? networkByChainId(chain.chainId) : undefined
  if (!n) throw new Error(`Altana does not support ${chain.name} (chainId ${chain.chainId})`)
  return n
}

let client: ReturnType<typeof createClient> | undefined
function altana() {
  // The ERC-8021 tag rides in every call the session sends: `altana,<our codes>` (Altana appends it to the inner call).
  client ??= createClient({ chains: [network()], ...(attributionCodes.length ? { appCode: attributionCodes } : {}) })
  return client
}

const feeTokens = () => chain.stablecoinList.filter((t) => t.currency === 'USD').map((t) => t.address)

const live = (s: StoredSession): Session => deserializeSession(s.serialized, signerFromPrivateKey(s.privateKey))

/** Turns Altana's relay and revert answers into words the owner understands, without leaking internals. */
function classify(message: string): 'failed' | 'limit_exceeded' | 'not_allowed' {
  const m = message.toLowerCase()
  if (/spend|limit|exceed|cap/.test(m)) return 'limit_exceeded'
  if (/unauthori[sz]ed|not allowed|permission|call.*not/.test(m)) return 'not_allowed'
  return 'failed'
}

export const altanaProvider: AgentWalletProvider = {
  async balances(address) {
    const tokens = chain.stablecoinList
    const res = await altana().balances({ wallet: address, tokens: tokens.map((t) => t.address) })
    return {
      native: res.native,
      tokens: (res.tokens ?? []).map((b, i) => ({ symbol: tokens[i].symbol, address: tokens[i].address, decimals: tokens[i].decimals, raw: b.ok ? b.raw : 0n })),
    }
  },
  async execute(session, calls) {
    try {
      // The relay fee is paid from the session's own caps, in the first dollar stablecoin the wallet holds
      // (proven on Celo Sepolia 29 Nov: without feeToken a session that may only spend stablecoins cannot pay it).
      const r = await altana().execute({ session: live(session), feeToken: feeTokens(), calls: calls.map((c) => ({ to: c.to, data: c.data, value: c.value ?? 0n })) })
      if (r.status === 'CONFIRMED' && r.transactionHash) return { status: 'sent', txHash: r.transactionHash }
      const message = `wallet relay answered ${r.status}${r.statusCode ? ` (${r.statusCode})` : ''}`
      return { status: r.statusCode && r.statusCode >= 500 ? 'failed' : classify(message), message, ...(r.transactionHash ? { txHash: r.transactionHash } : {}) }
    } catch (e) {
      const message = (e as Error).message.split('\n')[0].slice(0, 300)
      return { status: classify(message), message }
    }
  },
  async signX402(session, requirement, x402Version) {
    // Signed by hand rather than with fetchWithX402: that signs x402 v2, which buy's gateway on Celo refuses
    // (`no_matching_requirements`), while the same payment signed as v1 settled (Celo Sepolia, 29 Nov, tx 0xd3cd6dc3…).
    // A session granted without x402 approvals signs fine but its signature is refused at settlement (the account only
    // accepts it from an approved checker). Say so before paying: the owner grants the wallet again.
    const ready = await checkX402Approvals(live(session), requirement as unknown as X402Requirement, { publicClient: rpc() })
    if (!ready.ok) throw new Error('x402_not_enabled: this wallet session cannot pay x402 sellers yet; grant the wallet again from Wallet')
    const signed = await signX402Payment(live(session), requirement as unknown as X402Requirement, { x402Version })
    return signed.header
  },
  async hasSessionKey(address, publicKey) {
    return accountHasKey(rpc(), address, keyHashForSessionOrKey(publicKey))
  },
}

let provider: AgentWalletProvider = altanaProvider
export const agentWallet = () => provider
export const setAgentWalletProvider = (p: AgentWalletProvider) => { provider = p }
export const describeOutcome = json
