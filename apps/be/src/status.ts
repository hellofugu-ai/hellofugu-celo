// The public status page (status.hellofugu.xyz): every 5 minutes the backend checks HelloFugu itself and each outside
// service it depends on, stores one row per check (`service_checks`, kept 8 days), and `GET /v1/status` answers from
// those rows. On 13 Nov NEAR AI's embeddings endpoint hung and 1Click's quote API timed out for hours, and the team only
// found out with curl; the page shows it, with what each outage means for a HelloFugu user.
// The NEAR AI checks run in the engine (`GET /internal/v1/probes`), since only the engine holds the NEAR AI key.
// Upstream URLs are read per call, so tests can point them at fakes. Details are short and never carry keys or URLs.
import type { IncomingMessage, ServerResponse } from 'node:http'
import { RELAY_URL, TESTNET_RELAY_URL } from '@altananetwork/sdk'
import { chain } from './chain.ts'
import { query } from './db.ts'
import { engineFetch } from './engine.ts'
import { fetchFailure } from './http.ts'
import { report, verdict, type Check, type CheckStatus, type ServiceMeta, type StatusReport } from './statusMath.ts'

export const PROBE_EVERY_MS = 5 * 60_000
const KEEP_DAYS = 8
const CACHE_MS = 30_000

const teeExplorer = () => process.env.TEE_EXPLORER_URL ?? 'https://proof.t16z.com'
// Every upstream is read from the active chain (chains/chains.json); STATUS_* overrides point tests at fakes.
const celoRpc = () => process.env.STATUS_RPC_URL ?? chain.rpcUrl
const altanaRelay = () => process.env.STATUS_ALTANA_URL ?? (chain.testnet ? TESTNET_RELAY_URL : RELAY_URL)
const x402Facilitator = () => process.env.STATUS_X402_URL ?? chain.x402?.facilitatorUrl ?? 'https://api.x402.celo.org'
const textileApi = () => process.env.STATUS_TEXTILE_URL ?? 'https://api.textilecredit.com/v2'
// 1 USD₮ to IDRX on Celo mainnet: Textile FX prices only there; a preview moves nothing and needs no key.
const FX_PREVIEW = { chainId: 42220, sellToken: '0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e', buyToken: '0x18Bc5bcC660cf2B9cE3cd51a404aFe1a0cBD3C22', sellAmount: '1000000' }

export const SERVICES: (ServiceMeta & { degradedMs: number })[] = [
  { id: 'hellofugu-api', name: 'HelloFugu API', group: 'HelloFugu', degradedMs: 1_000, impact: 'The web app, sign-in and every Mind stop working.' },
  { id: 'hellofugu-engine', name: 'HelloFugu engine', group: 'HelloFugu', degradedMs: 2_000, impact: 'Minds cannot reply, run skills or run Autopilot jobs.' },
  { id: 'nearai-chat', name: 'NEAR AI Cloud: chat (private TEE)', group: 'AI', degradedMs: 10_000, impact: 'Minds cannot reply; nothing is paid or charged without a reply.' },
  { id: 'nearai-embeddings', name: 'NEAR AI Cloud: embeddings', group: 'AI', degradedMs: 5_000, impact: 'Chats and Autopilot run without searching past chats until it answers.' },
  { id: 'celo-rpc', name: 'Celo RPC', group: 'Celo', degradedMs: 3_000, impact: 'Sign-in, credit balances, top-ups and charges wait until it answers; nothing is charged twice.' },
  { id: 'altana-relay', name: 'Altana wallet relay', group: 'Celo', degradedMs: 3_000, impact: 'Minds cannot pay, swap or top up from their wallet; no payment goes out unchecked.' },
  { id: 'x402-facilitator', name: 'x402 facilitator (Celo)', group: 'Celo', degradedMs: 5_000, impact: 'Pay-per-request purchases (x402) cannot settle; nothing is paid without a settlement.' },
  { id: 'textile-fx', name: 'Textile FX quotes', group: 'Partners', degradedMs: 10_000, impact: 'Local stablecoin conversions (cNGN, IDRX, wBRL…) cannot be quoted or swapped.' },
  { id: 'tee-explorer', name: 'TEE Attestation Explorer', group: 'Partners', degradedMs: 5_000, impact: 'Check it in TEE Explorer cannot open a report; replies are still verified.' },
]

type Outcome = { ok: boolean; detail?: string; degraded?: boolean }
type Result = { service: string; status: CheckStatus; latencyMs: number | null; detail: string | null }

const clip = (text: string, max = 160) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)

// Times one probe and turns how it went into a stored check. A timeout or error is down, never thrown.
async function timed(service: string, timeoutMs: number, run: (signal: AbortSignal) => Promise<Outcome>): Promise<Result> {
  const meta = SERVICES.find((s) => s.id === service)!
  const started = Date.now()
  try {
    const out = await run(AbortSignal.timeout(timeoutMs))
    const latencyMs = Date.now() - started
    const status = out.ok && out.degraded ? 'degraded' : verdict(out.ok, latencyMs, meta.degradedMs)
    return { service, status, latencyMs, detail: out.detail ? clip(out.detail) : status === 'degraded' && out.ok ? `Slow: answered in ${(latencyMs / 1000).toFixed(1)} s.` : null }
  } catch (e) {
    const reason = fetchFailure(e)
    return { service, status: 'down', latencyMs: null, detail: reason === 'timeout' ? `No answer in ${timeoutMs / 1000} s.` : `Could not reach it (${reason}).` }
  }
}

const getOk = (url: string, signal: AbortSignal, init: RequestInit = {}) =>
  fetch(url, { redirect: 'manual', ...init, signal }).then((r) => ({ ok: r.ok, detail: r.ok ? undefined : `Answered HTTP ${r.status}.` }))

const probes: Record<string, () => Promise<Result>> = {
  'hellofugu-api': () => timed('hellofugu-api', 5_000, async () => {
    await query('select 1')
    return { ok: true }
  }),
  'hellofugu-engine': () => timed('hellofugu-engine', 10_000, async (signal) => {
    const res = await engineFetch('/v1/health', { signal })
    return { ok: res.ok, detail: res.ok ? undefined : `Answered HTTP ${res.status}.` }
  }),
  'celo-rpc': () => timed('celo-rpc', 10_000, async (signal) => {
    const res = await fetch(celoRpc(), { method: 'POST', signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] }) })
    const body = (await res.json().catch(() => ({}))) as { result?: string }
    return res.ok && body.result ? { ok: true } : { ok: false, detail: `Answered HTTP ${res.status} without a block number.` }
  }),
  'altana-relay': () => timed('altana-relay', 10_000, async (signal) => {
    const res = await fetch(altanaRelay(), { method: 'POST', signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'health', params: [] }) })
    const body = (await res.json().catch(() => ({}))) as { result?: { status?: string } }
    return res.ok && body.result?.status ? { ok: true } : { ok: false, detail: `Answered HTTP ${res.status} without a health status.` }
  }),
  'x402-facilitator': () => timed('x402-facilitator', 10_000, async (signal) => {
    const res = await fetch(`${x402Facilitator()}/supported`, { signal, redirect: 'error' })
    const body = (await res.json().catch(() => ({}))) as { kinds?: unknown[] }
    return res.ok && Array.isArray(body.kinds) ? { ok: true } : { ok: false, detail: `Answered HTTP ${res.status}${res.ok ? ' without its payment kinds.' : '.'}` }
  }),
  'textile-fx': () => timed('textile-fx', 20_000, async (signal) => {
    const res = await fetch(`${textileApi()}/rfq/preview`, { method: 'POST', signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify(FX_PREVIEW) })
    const body = (await res.json().catch(() => ({}))) as { data?: { status?: string; reason?: string } }
    if (res.ok && body.data?.status === 'quoted') return { ok: true }
    if (res.ok && body.data?.status === 'no_quote') return { ok: true, degraded: true, detail: `No maker quoted (${body.data.reason ?? 'no_quote'}).` }
    return { ok: false, detail: `Answered HTTP ${res.status}.` }
  }),
  'tee-explorer': () => timed('tee-explorer', 15_000, (signal) => getOk(teeExplorer(), signal, { method: 'HEAD' })),
}

type EngineProbe = { id: string; status: CheckStatus; latencyMs: number | null; detail: string | null }

// NEAR AI chat and embeddings, checked by the engine in one call. Without an answer from the engine nothing is known
// about NEAR AI, so nothing is stored for them this round (the page then shows "none" for that half hour).
async function nearAiProbes(): Promise<Result[]> {
  try {
    const res = await engineFetch('/internal/v1/probes', { signal: AbortSignal.timeout(45_000) })
    if (!res.ok) return []
    const body = (await res.json()) as { probes?: EngineProbe[] }
    return (body.probes ?? [])
      .filter((p) => (p.id === 'nearai-chat' || p.id === 'nearai-embeddings') && ['operational', 'degraded', 'down'].includes(p.status))
      .map((p) => ({ service: p.id, status: p.status, latencyMs: typeof p.latencyMs === 'number' ? Math.round(p.latencyMs) : null, detail: p.detail ? clip(String(p.detail)) : null }))
  } catch {
    return []
  }
}

// One round: every probe at once (one failing never stops the others), one row each, old rows dropped.
export async function runProbes(): Promise<Result[]> {
  const settled = await Promise.allSettled([...Object.values(probes).map((p) => p()), nearAiProbes()])
  const results = settled.flatMap((s) => (s.status === 'fulfilled' ? s.value : []))
  for (const r of results) {
    await query('insert into service_checks (service, status, latency_ms, detail) values ($1, $2, $3, $4)', [r.service, r.status, r.latencyMs, r.detail])
  }
  await query(`delete from service_checks where checked_at < now() - make_interval(days => $1)`, [KEEP_DAYS])
  cached = undefined
  return results
}

let cached: { at: number; report: StatusReport } | undefined
export const resetStatusCache = () => { cached = undefined }

export async function statusReport(now = new Date()): Promise<StatusReport> {
  if (cached && now.getTime() - cached.at < CACHE_MS) return cached.report
  const rows = await query<{ service: string; checked_at: Date; status: CheckStatus; latency_ms: number | null; detail: string | null }>(
    `select service, checked_at, status, latency_ms, detail from service_checks where checked_at > now() - interval '7 days'`,
  )
  const checks: Check[] = rows.map((r) => ({ service: r.service, checkedAt: new Date(r.checked_at), status: r.status, latencyMs: r.latency_ms, detail: r.detail }))
  const meta = SERVICES.map(({ id, name, group, impact }) => ({ id, name, group, impact }))
  const out = report(meta, checks, now)
  cached = { at: now.getTime(), report: out }
  return out
}

// Public and cross-origin on purpose: the status page lives on Vercel, reads it without cookies, and it holds nothing private.
const PUBLIC_HEADERS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, OPTIONS', 'access-control-allow-headers': 'content-type' }

export async function serveStatus(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method === 'OPTIONS') return void res.writeHead(204, { ...PUBLIC_HEADERS, 'access-control-max-age': '86400' }).end()
  if (req.method !== 'GET' && req.method !== 'HEAD') return void res.writeHead(405, { ...PUBLIC_HEADERS, 'content-type': 'application/json' }).end(JSON.stringify({ error: 'method_not_allowed' }))
  const body = JSON.stringify(await statusReport())
  res.writeHead(200, { ...PUBLIC_HEADERS, 'content-type': 'application/json', 'cache-control': 'public, max-age=30' })
  res.end(req.method === 'HEAD' ? undefined : body)
}

export function startStatusProbes(): void {
  const round = () => runProbes().catch((e) => console.error('status probes failed', e instanceof Error ? e.message : e))
  // A short pause first, so the engine (started alongside) is up for the first round.
  setTimeout(round, 20_000).unref()
  setInterval(round, PROBE_EVERY_MS).unref()
}
