// A Mind's wallet on Celo: the owner's Altana smart agentic wallet, which the Mind uses through a session key the owner
// granted in the browser with their passkey (per-token spend caps, a contract allowlist, an expiry; enforced on chain,
// revocable in one transaction). The backend stores only that session half, encrypted, and never holds the owner key:
// it cannot raise a cap, add a contract or move funds outside the session. Deleting a Mind therefore never strands
// funds (the wallet stays the owner's), unlike a custodial agent key.
import { getAddress, isAddress, type Address, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { z } from 'zod'
import { agentWallet, type StoredSession } from './agentWallet.ts'
import { chain } from './chain.ts'
import { config } from './config.ts'
import { decrypt, encrypt } from './crypto.ts'
import { query } from './db.ts'
import { HttpError } from './http.ts'

// The units of a stablecoin amount, from a decimal string with at most `decimals` places.
export function toUnits(amount: string, decimals: number): bigint {
  const m = /^(\d{1,12})(?:\.(\d+))?$/.exec(amount.trim())
  if (!m || (m[2]?.length ?? 0) > decimals) throw new HttpError(400, 'invalid_amount', { decimals })
  return BigInt(m[1]) * 10n ** BigInt(decimals) + BigInt((m[2] ?? '').padEnd(decimals, '0') || '0')
}
export function fromUnits(units: bigint | string, decimals: number): string {
  const v = BigInt(units)
  const neg = v < 0n
  const a = neg ? -v : v
  const whole = a / 10n ** BigInt(decimals)
  const frac = (a % 10n ** BigInt(decimals)).toString().padStart(decimals, '0').replace(/0+$/, '')
  return `${neg ? '-' : ''}${whole}${frac ? `.${frac}` : ''}`
}

// A try-out user's Mind, or an Attack Playground Mind (#129): no wallet of its own (try-outs never touch real funds).
export async function isDemoMind(mindId: string): Promise<boolean> {
  const [r] = await query<{ demo: boolean }>(
    'select u.is_demo or m.playground_attack is not null as demo from minds m join users u on u.id = m.user_id where m.id = $1', [mindId])
  return r?.demo === true
}

type Row = { address: string; chain_id: number; session_public_key: string; session_ciphertext: string; permissions: StoredSession['serialized']['permissions']; expires_at: Date; grant_tx: string | null; revoked_at: Date | null }

async function row(mindId: string): Promise<Row | null> {
  const [r] = await query<Row>('select address, chain_id, session_public_key, session_ciphertext, permissions, expires_at, grant_tx, revoked_at from mind_agent_wallets where mind_id = $1 and chain_id = $2', [mindId, chain.chainId])
  return r ?? null
}

export async function hasWallet(mindId: string): Promise<boolean> {
  const r = await row(mindId)
  return !!r && !r.revoked_at && r.expires_at.getTime() > Date.now()
}

/** The live session for the Mind's payment tools. 404 no_wallet; 409 session_expired / session_revoked. */
export async function sessionOf(mindId: string): Promise<StoredSession & { address: Address }> {
  if (await isDemoMind(mindId)) throw new HttpError(404, 'no_wallet')
  const r = await row(mindId)
  if (!r) throw new HttpError(404, 'no_wallet')
  if (r.revoked_at) throw new HttpError(409, 'session_revoked')
  if (r.expires_at.getTime() <= Date.now()) throw new HttpError(409, 'session_expired')
  const { privateKey, serialized } = JSON.parse(decrypt(config.secretsMasterKey, r.session_ciphertext, `session:${mindId}`)) as StoredSession
  return { privateKey, serialized, address: getAddress(r.address) }
}

/**
 * What the owner should grant, built from chains/chains.json: calls only to the chain's stablecoins, our Credits
 * contract (top-ups) and, where the chain has them, Textile FX; a daily spend cap per stablecoin. The FE shows it and
 * the owner can lower the caps before signing with their passkey.
 */
export function recommendedPermissions(dailyUsd = 10) {
  const targets: { to: Address; label: string }[] = chain.stablecoinList.map((t) => ({ to: t.address, label: t.symbol }))
  if (chain.contracts?.credits) targets.push({ to: chain.contracts.credits, label: 'HelloFugu Credits' })
  if (chain.textile) targets.push({ to: chain.textile.reactor, label: 'Textile FX' })
  if (chain.bridge?.contract) targets.push({ to: chain.bridge.contract, label: 'LI.FI bridge' })
  const spend = chain.stablecoinList.filter((t) => t.currency === 'USD').map((t) => ({ token: t.address, symbol: t.symbol, limit: (BigInt(dailyUsd) * 10n ** BigInt(t.decimals)).toString(), period: 'day' as const }))
  return { chainId: chain.chainId, calls: targets, spend, expiryDays: 30 }
}

const hex = z.string().regex(/^0x[0-9a-fA-F]+$/)
export const connectWalletSchema = z.object({
  address: z.string().refine(isAddress, 'an EVM address'),
  sessionPrivateKey: hex.length(66),
  session: z.object({
    walletAddress: z.string().refine(isAddress),
    publicKey: hex,
    permissions: z.object({
      calls: z.array(z.record(z.string(), z.string())).min(1, 'a session without a call allowlist could call anything; grant one with calls'),
      spend: z.array(z.object({ limit: z.string().regex(/^\d+$/), period: z.string(), token: z.string().optional() })).optional(),
    }),
    expiry: z.number().int(),
  }).passthrough(),
  grantTx: hex.length(66).optional(),
})

/**
 * Stores the session the owner just granted. Refused unless the session belongs to that wallet, the key matches, it
 * has a call allowlist and an expiry within 90 days, and the wallet's account on chain really holds the key.
 */
export async function connectWallet(mindId: string, body: z.infer<typeof connectWalletSchema>) {
  const address = getAddress(body.address)
  if (getAddress(body.session.walletAddress) !== address) throw new HttpError(400, 'session_wallet_mismatch')
  const derived = privateKeyToAccount(body.sessionPrivateKey as Hex).publicKey.toLowerCase()
  if (derived !== body.session.publicKey.toLowerCase()) throw new HttpError(400, 'session_key_mismatch')
  const now = Math.floor(Date.now() / 1000)
  if (body.session.expiry <= now + 60 || body.session.expiry > now + 90 * 86400) throw new HttpError(400, 'session_expiry_out_of_range')
  if (!(await agentWallet().hasSessionKey(address, body.session.publicKey as Hex))) throw new HttpError(400, 'session_not_on_chain')
  const stored: StoredSession = { privateKey: body.sessionPrivateKey as Hex, serialized: body.session as unknown as StoredSession['serialized'] }
  await query(
    `insert into mind_agent_wallets (mind_id, chain_id, address, session_public_key, session_ciphertext, permissions, expires_at, grant_tx)
     values ($1, $2, $3, $4, $5, $6, to_timestamp($7), $8)
     on conflict (mind_id) do update set chain_id = excluded.chain_id, address = excluded.address, session_public_key = excluded.session_public_key,
       session_ciphertext = excluded.session_ciphertext, permissions = excluded.permissions, expires_at = excluded.expires_at,
       grant_tx = excluded.grant_tx, revoked_at = null, created_at = now()`,
    [mindId, chain.chainId, address.toLowerCase(), body.session.publicKey.toLowerCase(), encrypt(config.secretsMasterKey, JSON.stringify(stored), `session:${mindId}`),
      JSON.stringify(body.session.permissions), body.session.expiry, body.grantTx ?? null],
  )
  return getWallet(mindId)
}

/** After the owner revoked the session on chain (one passkey transaction in the FE), forget it here too. */
export async function markRevoked(mindId: string) {
  const r = await row(mindId)
  if (!r) throw new HttpError(404, 'no_wallet')
  if (await agentWallet().hasSessionKey(getAddress(r.address), r.session_public_key as Hex)) throw new HttpError(409, 'session_still_on_chain')
  await query('update mind_agent_wallets set revoked_at = now(), session_ciphertext = $2 where mind_id = $1', [mindId, encrypt(config.secretsMasterKey, '{}', `session:${mindId}`)])
}

export async function getWallet(mindId: string) {
  const r = await row(mindId)
  if (!r) throw new HttpError(404, 'no_wallet')
  const address = getAddress(r.address)
  const b = await agentWallet().balances(address).catch(() => null)
  const symbolOf = (token?: string) => chain.stablecoinList.find((t) => t.address.toLowerCase() === token?.toLowerCase())
  return {
    address,
    chainId: r.chain_id,
    explorer: `${chain.explorer}/address/${address}`,
    // Altana's explorer answers /account/<lowercase address>; /wallet/ and a checksummed address are "Not found" (7 Dec 2026).
    altanaExplorer: chain.altana ? `${chain.altana.explorer}/account/${address.toLowerCase()}` : null,
    native: b ? { symbol: chain.nativeSymbol, amount: fromUnits(b.native, 18) } : null,
    balances: b ? b.tokens.map((t) => ({ symbol: t.symbol, address: t.address, decimals: t.decimals, amount: fromUnits(t.raw, t.decimals) })) : null,
    session: {
      publicKey: r.session_public_key,
      expiresAt: r.expires_at.toISOString(),
      revoked: !!r.revoked_at,
      expired: r.expires_at.getTime() <= Date.now(),
      grantTx: r.grant_tx,
      allowedContracts: (r.permissions.calls ?? []).map((c: Record<string, string>) => ({ to: c.to ?? null, signature: c.signature ?? null, label: symbolOf(c.to)?.symbol ?? (c.to?.toLowerCase() === chain.contracts?.credits.toLowerCase() ? 'HelloFugu Credits' : c.to?.toLowerCase() === chain.textile?.reactor.toLowerCase() ? 'Textile FX' : c.to?.toLowerCase() === chain.nativeToken?.toLowerCase() ? chain.nativeSymbol : c.to?.toLowerCase() === chain.bridge?.contract?.toLowerCase() ? 'LI.FI bridge' : null) })),
      spendCaps: (r.permissions.spend ?? []).map((s: { token?: string; limit: string; period: string }) => {
        const t = symbolOf(s.token)
        return { token: s.token ?? null, symbol: t?.symbol ?? chain.nativeSymbol, limit: fromUnits(s.limit, t?.decimals ?? 18), period: s.period }
      }),
    },
  }
}

/** The session's spend cap for a token per period, in units (null: no cap on that token, so the session cannot spend it). */
export async function spendCapOf(mindId: string, token: Address): Promise<{ limit: bigint; period: string } | null> {
  const r = await row(mindId)
  const s = (r?.permissions.spend ?? []).find((x: { token?: string }) => x.token?.toLowerCase() === token.toLowerCase()) as { limit: string; period: string } | undefined
  return s ? { limit: BigInt(s.limit), period: s.period } : null
}
