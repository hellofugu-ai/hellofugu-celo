// A stand-in for the Mind's Altana smart wallet (src/agentWallet.ts), in memory: balances per address and token, the
// session keys each wallet's account holds, and every call a session sent. Like the chain, a session may only call the
// contracts its allowlist names, and an ERC-20 `transfer` over the session's spend cap for that token (counted per UTC
// day, like Altana's `period: 'day'`) is refused with `limit_exceeded`. Swap it in with setAgentWalletProvider.
import { randomBytes } from 'node:crypto'
import { decodeFunctionData, erc20Abi, getAddress, type Address, type Hex } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import type { AgentCall, AgentWalletProvider, ExecuteOutcome, StoredSession } from '../src/agentWallet.ts'

// The active chain's stablecoins (chains/chains.json, celo-sepolia): what balances() reports, in this order.
export const TOKENS = {
  USDT: { symbol: 'USDT', address: '0xd077A400968890Eacc75cdc901F0356c943e4fDb' as Address, decimals: 6 },
  USDC: { symbol: 'USDC', address: '0x01C5C0122039549AD1493B8220cABEdD739BC44E' as Address, decimals: 6 },
}
const LIST = [TOKENS.USDT, TOKENS.USDC]

type Spend = { token?: string; limit: string; period: string }
type Executed = { address: Address; publicKey: Hex; calls: AgentCall[]; outcome: ExecuteOutcome }

const lc = (a: string) => a.toLowerCase()
const day = () => new Date().toISOString().slice(0, 10)
export const randomAddress = () => getAddress(`0x${randomBytes(20).toString('hex')}`)
export const units = (amount: string, decimals = 6) => {
  const [w, f = ''] = amount.split('.')
  return BigInt(w) * 10n ** BigInt(decimals) + BigInt(f.padEnd(decimals, '0') || '0')
}

export const fakeWallet = {
  // address (lowercase) → native balance and token balances (token address lowercase → raw units).
  accounts: new Map<string, { native: bigint; tokens: Map<string, bigint> }>(),
  // address (lowercase) → session public keys (lowercase) its account holds.
  keys: new Map<string, Set<string>>(),
  // Spent today per wallet, session key and token: `${address}:${publicKey}:${token}:${day}` → raw units.
  spent: new Map<string, bigint>(),
  executed: [] as Executed[],
  balanceReads: 0,
  // Tests force failures: the next `failNext` execute() calls answer `failed` (a relay error); `balancesDown` throws.
  failNext: 0,
  balancesDown: false,
  // Every x402 payment signed (requirement and version); the header is a fake the test seller can recognise.
  signed: [] as { requirement: Record<string, unknown>; version: 1 | 2 }[],

  fund(address: string, token: keyof typeof TOKENS, amount: string, native = 0n) {
    const a = this.account(address)
    a.tokens.set(lc(TOKENS[token].address), units(amount, TOKENS[token].decimals))
    if (native) a.native = native
  },
  account(address: string) {
    let a = this.accounts.get(lc(address))
    if (!a) this.accounts.set(lc(address), (a = { native: 0n, tokens: new Map() }))
    return a
  },
  balanceOf(address: string, token: keyof typeof TOKENS) { return this.account(address).tokens.get(lc(TOKENS[token].address)) ?? 0n },
  addKey(address: string, publicKey: string) {
    let s = this.keys.get(lc(address))
    if (!s) this.keys.set(lc(address), (s = new Set()))
    s.add(lc(publicKey))
  },
  /** Spending the session already did today outside the test (e.g. from another app), counted against its cap. */
  spendToday(address: string, publicKey: string, token: keyof typeof TOKENS, amount: string) {
    this.spent.set(`${lc(address)}:${lc(publicKey)}:${lc(TOKENS[token].address)}:${day()}`, units(amount, TOKENS[token].decimals))
  },
  /** The owner revokes the session on chain (one passkey transaction in the app). */
  revoke(address: string, publicKey: string) { this.keys.get(lc(address))?.delete(lc(publicKey)) },

  /**
   * What the owner does in the app: a fresh session key, granted on chain (unless `onChain: false`) with daily caps per
   * token (decimal strings) and a call allowlist (the stablecoins by default). Returns the body for
   * POST /v1/minds/{id}/wallet. The wallet is funded with `fund` (1 USDT unless given).
   */
  grant(opts: { address?: Address; caps?: Partial<Record<keyof typeof TOKENS, string>>; calls?: Address[]; expiry?: number; onChain?: boolean; fund?: Partial<Record<keyof typeof TOKENS, string>> } = {}) {
    const address = opts.address ?? randomAddress()
    const sessionPrivateKey = generatePrivateKey()
    const publicKey = privateKeyToAccount(sessionPrivateKey).publicKey
    const caps = opts.caps ?? { USDT: '1' }
    const spend = Object.entries(caps).map(([sym, limit]) => ({ token: TOKENS[sym as keyof typeof TOKENS].address, limit: units(limit!, 6).toString(), period: 'day' }))
    const calls = (opts.calls ?? LIST.map((t) => t.address)).map((to) => ({ to }))
    if (opts.onChain !== false) this.addKey(address, publicKey)
    for (const [sym, amount] of Object.entries(opts.fund ?? { USDT: '1' })) this.fund(address, sym as keyof typeof TOKENS, amount!)
    const body = {
      address,
      sessionPrivateKey,
      session: { walletAddress: address, publicKey, permissions: { calls, spend }, expiry: opts.expiry ?? Math.floor(Date.now() / 1000) + 30 * 86400 },
    }
    return { address, publicKey, sessionPrivateKey, body }
  },
}

function refuse(status: 'failed' | 'limit_exceeded' | 'not_allowed', message: string): ExecuteOutcome {
  return { status, message }
}

export const fakeWalletProvider: AgentWalletProvider = {
  async balances(address) {
    fakeWallet.balanceReads++
    if (fakeWallet.balancesDown) throw new Error('wallet relay unreachable')
    const a = fakeWallet.account(address)
    return { native: a.native, tokens: LIST.map((t) => ({ ...t, raw: a.tokens.get(lc(t.address)) ?? 0n })) }
  },
  async execute(session: StoredSession, calls: AgentCall[]) {
    const s = session.serialized as unknown as { walletAddress: Address; publicKey: Hex; permissions: { calls: { to?: string }[]; spend?: Spend[] } }
    const record = (outcome: ExecuteOutcome) => { fakeWallet.executed.push({ address: s.walletAddress, publicKey: s.publicKey, calls, outcome }); return outcome }
    if (fakeWallet.failNext > 0) { fakeWallet.failNext--; return record(refuse('failed', 'wallet relay answered FAILED (500)')) }
    if (!fakeWallet.keys.get(lc(s.walletAddress))?.has(lc(s.publicKey))) return record(refuse('not_allowed', 'session key is not authorized on this account'))
    const allowed = new Set(s.permissions.calls.map((c) => lc(c.to ?? '')))
    // Checked as one batch, like the chain: any refused call refuses all of them.
    const transfers: { token: string; to: Address; amount: bigint }[] = []
    for (const c of calls) {
      if (!allowed.has(lc(c.to))) return record(refuse('not_allowed', `call to ${c.to} is not allowed by the session`))
      let decoded
      try { decoded = decodeFunctionData({ abi: erc20Abi, data: c.data }) } catch { continue }
      if (decoded.functionName !== 'transfer') continue
      const [to, amount] = decoded.args as [Address, bigint]
      transfers.push({ token: lc(c.to), to, amount })
    }
    for (const t of transfers) {
      const cap = (s.permissions.spend ?? []).find((x) => lc(x.token ?? '') === t.token)
      if (!cap) return record(refuse('not_allowed', `the session has no spend permission for ${t.token}`))
      const key = `${lc(s.walletAddress)}:${lc(s.publicKey)}:${t.token}:${day()}`
      if ((fakeWallet.spent.get(key) ?? 0n) + t.amount > BigInt(cap.limit)) return record(refuse('limit_exceeded', 'spend limit exceeded for this period'))
      if ((fakeWallet.account(s.walletAddress).tokens.get(t.token) ?? 0n) < t.amount) return record(refuse('failed', 'transfer amount exceeds balance'))
    }
    for (const t of transfers) {
      const key = `${lc(s.walletAddress)}:${lc(s.publicKey)}:${t.token}:${day()}`
      fakeWallet.spent.set(key, (fakeWallet.spent.get(key) ?? 0n) + t.amount)
      const from = fakeWallet.account(s.walletAddress)
      from.tokens.set(t.token, (from.tokens.get(t.token) ?? 0n) - t.amount)
      const to = fakeWallet.account(t.to)
      to.tokens.set(t.token, (to.tokens.get(t.token) ?? 0n) + t.amount)
    }
    return record({ status: 'sent', txHash: `0x${randomBytes(32).toString('hex')}` as Hex })
  },
  async signX402(_session, requirement, version) {
    fakeWallet.signed.push({ requirement, version })
    return Buffer.from(JSON.stringify({ fake: true, version, payTo: requirement.payTo })).toString('base64')
  },
  async hasSessionKey(address, publicKey) {
    return fakeWallet.keys.get(lc(address))?.has(lc(publicKey)) ?? false
  },
}
