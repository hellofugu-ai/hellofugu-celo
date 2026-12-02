// Judge try-out mode (#43): `POST /v1/auth/demo` opens a session for a fresh demo user, so judges can try HelloFugu
// on testnet without a wallet. Each judge gets their own user. Limits keep the shared NEAR AI credit and the shared
// demo wallet alive: runs per demo user, runs and sign-ups per IP per hour, sent payments per demo user.
// The run limits for every user (try-out or wallet) and the sign-in challenge limit live here too (`config.limits`).
import type { IncomingMessage } from 'node:http'
import { isIP, isIPv6 } from 'node:net'
import { config } from './config.ts'
import { assertCredits } from './credits.ts'
import { newId, randomToken, sameSecret, sha256 } from './crypto.ts'
import { query } from './db.ts'
import { HttpError } from './http.ts'
import type { User } from './auth.ts'

// Behind the Cloudflare Tunnel the visitor's address is in CF-Connecting-IP; the container firewall only lets the
// tunnel host reach the backend, so the header cannot be set by anyone else there.
// What the per-IP limits count. An IPv6 customer gets a whole /64 (2^64 addresses) and can send each request from a
// new one, so an IPv6 address counts as its /64. IPv4, and IPv4 written as ::ffff:a.b.c.d, count as the address.
export function ipKey(ip: string): string {
  const addr = ip.split('%')[0]
  if (!isIPv6(addr)) return ip
  const mapped = addr.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)
  if (mapped) return mapped[1]
  const [head, tail] = addr.split('::')
  const h = head ? head.split(':') : []
  const groups = tail === undefined ? h : [...h, ...Array(Math.max(0, 8 - h.length - (tail ? tail.split(':').length : 0))).fill('0'), ...(tail ? tail.split(':') : [])]
  return `${groups.slice(0, 4).map((g) => g.toLowerCase().replace(/^0+(?=.)/, '')).join(':')}::/64`
}
// The web app's proxy on Vercel (apps/fe/proxy.ts) reaches the backend from Vercel's address, so CF-Connecting-IP is
// Vercel's and every visitor would share one limit. The proxy sends the visitor's address in X-HelloFugu-Client-IP;
// it counts only with the shared secret (FE_PROXY_SECRET) and when it is an IP address.
export function clientIp(req: IncomingMessage): string {
  const secret = config.proxySecret
  const given = req.headers['x-hellofugu-proxy-secret']
  const forwarded = String(req.headers['x-hellofugu-client-ip'] ?? '').trim()
  if (secret && typeof given === 'string' && sameSecret(given, secret) && isIP(forwarded)) return ipKey(forwarded)
  return ipKey(String(req.headers['cf-connecting-ip'] ?? req.socket.remoteAddress ?? 'unknown'))
}

// In memory: one backend instance. A restart forgets the hourly windows, the per-user limits are in the DB.
const windows = new Map<string, number[]>()
function hit(key: string, max: number, now = Date.now()): boolean {
  const recent = (windows.get(key) ?? []).filter((t) => t > now - 3600_000)
  if (recent.length >= max) { windows.set(key, recent); return false }
  recent.push(now)
  windows.set(key, recent)
  return true
}
// True when the window is already at `max`; records nothing.
function full(key: string, max: number, now = Date.now()): boolean {
  return (windows.get(key) ?? []).filter((t) => t > now - 3600_000).length >= max
}
export const resetDemoWindows = () => { windows.clear(); today = { day: '', n: 0, at: 0 } }
// Drops keys with no hit in the last hour, so one-off visitors do not stay in memory until a restart.
export function sweepDemoWindows(now = Date.now()): number {
  for (const [key, times] of windows) if (!times.some((t) => t > now - 3600_000)) windows.delete(key)
  return windows.size
}
setInterval(sweepDemoWindows, 10 * 60_000).unref()

export async function createDemoUser(req: IncomingMessage): Promise<{ user: User; token: string }> {
  if (!config.demoMode) throw new HttpError(404, 'not_found')
  if (!hit(`signup:${clientIp(req)}`, config.demo.signupsPerIpPerHour)) throw new HttpError(429, 'demo_rate_limited')
  const user: User = { id: newId('usr'), address: `demo:${randomToken(9)}`, demo: true }
  // `demo:` cannot be a NEAR account id (no colons), so a demo user never collides with a wallet login.
  await query('insert into users (id, wallet_address, is_demo) values ($1, $2, true)', [user.id, user.address])
  const token = randomToken()
  await query('insert into sessions (token_hash, user_id, expires_at) values ($1, $2, $3)', [sha256(token), user.id, new Date(Date.now() + config.sessionTtlMs)])
  return { user, token }
}

// Sign-in challenges per IP per hour: each one inserts a row, and nothing else limits a caller without a session.
export function assertChallengeAllowed(req: IncomingMessage) {
  if (!hit(`challenge:${clientIp(req)}`, config.limits.challengesPerIpPerHour)) throw new HttpError(429, 'auth_rate_limited')
}

// Runs started today (UTC) by everyone, for the global cap. The count is read at most once per GLOBAL_TTL_MS and bumped
// here for every run this process lets through in between, so it never falls behind its own traffic. It only goes up
// within a day: deleting a Mind deletes its runs, which must not give the capacity back.
const GLOBAL_TTL_MS = 5_000
let today = { day: '', n: 0, at: 0 }
const utcDay = (now: number) => new Date(now).toISOString().slice(0, 10)
async function runsToday(now: number): Promise<number> {
  const day = utcDay(now)
  if (today.day !== day || now - today.at > GLOBAL_TTL_MS) {
    const [{ n }] = await query<{ n: number }>('select count(*)::int as n from runs where started_at >= $1', [new Date(`${day}T00:00:00Z`)])
    today = { day, n: today.day === day ? Math.max(n, today.n) : n, at: now }
  }
  return today.n
}

// Before every chat, approve/decline, builder, Attack Playground and Telegram run. Try-out users keep their own limits
// (#43); every user, try-out or wallet, also has runs per hour and per UTC day, and all users together share a cap per
// UTC day (`config.limits`). Counted from `runs` through the user's Minds, like the try-out count. The hourly limit is
// also kept in memory, where it counts approve/decline answers too and survives a deleted Mind (whose runs are gone).
export async function assertRunAllowed(user: User, req: IncomingMessage) {
  const now = Date.now()
  const { limits } = config
  if (user.demo) {
    const [{ n }] = await query<{ n: number }>('select count(*)::int as n from runs r join minds m on m.id = r.mind_id where m.user_id = $1', [user.id])
    if (n >= config.demo.runsPerUser) throw new HttpError(429, 'demo_run_limit', { limit: config.demo.runsPerUser })
  }
  const hourAgo = new Date(now - 3600_000)
  const dayStart = new Date(`${utcDay(now)}T00:00:00Z`)
  const [mine] = await query<{ hour: number; day: number }>(
    `select count(*) filter (where r.started_at > $2)::int as hour, count(*) filter (where r.started_at >= $3)::int as day
     from runs r join minds m on m.id = r.mind_id where m.user_id = $1 and r.started_at > $4`,
    [user.id, hourAgo, dayStart, hourAgo < dayStart ? hourAgo : dayStart],
  )
  if (mine.hour >= limits.runsPerUserPerHour) throw new HttpError(429, 'run_rate_limited', { limit: limits.runsPerUserPerHour, window: 'hour' })
  if (mine.day >= limits.runsPerUserPerDay) throw new HttpError(429, 'run_rate_limited', { limit: limits.runsPerUserPerDay, window: 'day' })
  if (limits.runsPerDayGlobal > 0 && (await runsToday(now)) >= limits.runsPerDayGlobal) throw new HttpError(429, 'daily_capacity_reached', { limit: limits.runsPerDayGlobal })
  // Check both windows before recording either, so a refused run uses up no slot.
  const ipKey = `run:${clientIp(req)}`
  const userKey = `user-run:${user.id}`
  if (user.demo && full(ipKey, config.demo.runsPerIpPerHour, now)) throw new HttpError(429, 'demo_rate_limited')
  if (full(userKey, limits.runsPerUserPerHour, now)) throw new HttpError(429, 'run_rate_limited', { limit: limits.runsPerUserPerHour, window: 'hour' })
  // Pay as you go: the owner must have credits left (read on chain) before anything is recorded.
  await assertCredits(user)
  if (user.demo) hit(ipKey, config.demo.runsPerIpPerHour, now)
  hit(userKey, limits.runsPerUserPerHour, now)
  today.n++
}

// Owner-only actions a demo user cannot take: the FE shows "connect a wallet to do this".
export function denyDemo(user: User, action: string) {
  if (user.demo) throw new HttpError(403, 'demo_not_allowed', { action })
}

// The payment cap for a demo user, enforced in sendPayment (src/payments.ts) under a per-user lock.
export const demoPaymentCap = (userId: string) => ({ userId, max: config.demo.paymentsPerUser, message: `demo limit: ${config.demo.paymentsPerUser} payments per visitor` })

// Deletes demo users older than the retention (their Minds, runs, sessions cascade). `dropMind` removes what the
// engine stores for a Mind (workflows, schedules) first.
export async function cleanupDemoUsers(dropMind: (mindId: string) => Promise<void>): Promise<number> {
  const users = await query<{ id: string }>(`select id from users where is_demo and created_at < now() - make_interval(days => $1)`, [config.demo.retentionDays])
  for (const u of users) {
    for (const m of await query<{ id: string }>('select id from minds where user_id = $1', [u.id])) await dropMind(m.id).catch(() => {})
    await query('delete from users where id = $1', [u.id])
  }
  return users.length
}
