// Sign-In with Ethereum (EIP-4361, #8 on Celo): the backend issues a one-time nonce, the wallet signs a SIWE message
// for our domain, chain and nonce, the backend verifies it (EOA signatures and smart-wallet signatures through
// ERC-1271 / ERC-6492, so Altana passkey wallets and MiniPay work too) and opens a session.
import type { IncomingMessage } from 'node:http'
import { getAddress, isAddress, recoverMessageAddress, type Hex } from 'viem'
import { parseSiweMessage, verifySiweMessage } from 'viem/siwe'
import { z } from 'zod'
import { chain, rpc } from './chain.ts'
import { config } from './config.ts'
import { newId, randomToken, sha256 } from './crypto.ts'
import { query } from './db.ts'
import { HttpError, cookie } from './http.ts'

export const SESSION_COOKIE = 'hf_session'

export type User = { id: string; address: string; demo?: boolean }

export async function createChallenge() {
  // SIWE nonces are alphanumeric, at least 8 characters.
  const nonce = randomToken(24).replace(/[^A-Za-z0-9]/g, '').slice(0, 24).padEnd(16, '0')
  await query('insert into auth_nonces (nonce, expires_at) values ($1, $2)', [nonce, new Date(Date.now() + config.nonceTtlMs)])
  // Expired challenges are useless; drop them here instead of running a job.
  await query('delete from auth_nonces where expires_at < now() - interval \'1 hour\'')
  return { nonce, domain: config.authDomain, uri: config.feOrigin, chainId: chain.chainId, statement: config.authStatement, version: '1' as const }
}

export const loginSchema = z.object({
  message: z.string().min(50).max(2000),
  signature: z.string().regex(/^0x[0-9a-fA-F]+$/).max(20000),
})

export async function login(body: z.infer<typeof loginSchema>): Promise<{ user: User; token: string }> {
  const fields = parseSiweMessage(body.message)
  if (!fields.nonce || !fields.address || !isAddress(fields.address)) throw new HttpError(401, 'invalid_message')
  // Consume the nonce first, atomically: a replayed or expired nonce never reaches signature checks.
  const used = await query('update auth_nonces set used_at = now() where nonce = $1 and used_at is null and expires_at > now() returning nonce', [fields.nonce])
  if (!used.length) throw new HttpError(401, 'invalid_nonce')
  if (fields.domain !== config.authDomain || fields.chainId !== chain.chainId) throw new HttpError(401, 'invalid_message')
  if (fields.expirationTime && fields.expirationTime.getTime() < Date.now()) throw new HttpError(401, 'invalid_message')
  // A plain wallet (EOA) signature is checked locally; anything else (a smart wallet: ERC-1271 / ERC-6492) on chain.
  let ok = await recoverMessageAddress({ message: body.message, signature: body.signature as Hex })
    .then((a) => a.toLowerCase() === fields.address!.toLowerCase(), () => false)
  if (!ok) {
    ok = await verifySiweMessage(rpc(), { message: body.message, signature: body.signature as Hex, domain: config.authDomain, nonce: fields.nonce }).catch(() => false)
  }
  if (!ok) throw new HttpError(401, 'invalid_signature')
  const address = getAddress(fields.address).toLowerCase()
  const [row] = await query<{ id: string }>(
    'insert into users (id, wallet_address) values ($1, $2) on conflict (wallet_address) do update set wallet_address = excluded.wallet_address returning id',
    [newId('usr'), address],
  )
  const token = randomToken()
  await query('insert into sessions (token_hash, user_id, expires_at) values ($1, $2, $3)', [sha256(token), row.id, new Date(Date.now() + config.sessionTtlMs)])
  return { user: { id: row.id, address }, token }
}

export async function sessionUser(req: IncomingMessage): Promise<User | null> {
  const token = cookie(req, SESSION_COOKIE)
  if (!token) return null
  const [row] = await query<{ id: string; wallet_address: string; is_demo: boolean }>(
    'select u.id, u.wallet_address, u.is_demo from sessions s join users u on u.id = s.user_id where s.token_hash = $1 and s.expires_at > now()',
    [sha256(token)],
  )
  if (!row) return null
  // Guest sessions only count while guest mode is on; turning it off signs every guest out.
  if (row.is_demo && !config.demoMode) return null
  return { id: row.id, address: row.wallet_address, ...(row.is_demo ? { demo: true } : {}) }
}

export async function requireUser(req: IncomingMessage): Promise<User> {
  const user = await sessionUser(req)
  if (!user) throw new HttpError(401, 'unauthorized')
  return user
}

export async function logout(req: IncomingMessage) {
  const token = cookie(req, SESSION_COOKIE)
  if (token) await query('delete from sessions where token_hash = $1', [sha256(token)])
}
