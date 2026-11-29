// Short local load test of the payment paths: the engine's `send_payment` (`POST /internal/v1/wallet/send_payment`, with
// the run's wallet token, as the engine calls it) through the Mind's wallet session (the in-memory fake Altana wallet),
// several at once per Mind, and the owner's payments CSV and Excel file (`GET /v1/minds/{id}/payments.csv` and `.xlsx`),
// each Mind starting with 200 stored payments and their runs' events. Every answer must be right: a payment within the
// session is `sent` with a tx hash, one in a token the session has no allowance for is `not_allowed`, the wallet's
// balance moves by exactly what was sent, and the CSV and Excel file hold one row per stored payment. Fake engine, fake
// wallet, local Postgres. Never point this at a public endpoint.
// Run: bun run load:payments   (env: VUS=10, DURATION_S=10)
import type { AddressInfo } from 'node:net'
import { randomBytes } from 'node:crypto'
import { ENGINE_KEY, engine } from '../test/fake-engine.ts'
import { fakeWallet, fakeWalletProvider, randomAddress, units } from '../test/fake-wallet.ts'

const VUS = Number(process.env.VUS ?? 10)
const DURATION_S = Number(process.env.DURATION_S ?? 10)
const PAYMENTS_PER_MIND = 200
const PARALLEL = 5

await new Promise<void>((r) => engine.listen(0, r))
process.env.ENGINE_URL = `http://127.0.0.1:${(engine.address() as AddressInfo).port}`
process.env.ENGINE_API_KEY = ENGINE_KEY
process.env.DATABASE_URL ??= 'postgresql://hellofugu:hellofugu-dev-only@localhost:55432/hellofugu'
process.env.SECRETS_MASTER_KEY ??= randomBytes(32).toString('base64')
// Pay as you go stays off: with a biller key every run would first read the owner's credits on chain.
delete process.env.BILLER_PRIVATE_KEY

const { server } = await import('../src/server.ts')
const { migrate, pool, query } = await import('../src/db.ts')
const { newId, randomToken, sha256 } = await import('../src/crypto.ts')
const { issueWalletToken } = await import('../src/walletToken.ts')
const { setAgentWalletProvider } = await import('../src/agentWallet.ts')
setAgentWalletProvider(fakeWalletProvider)
await migrate()
await new Promise<void>((r) => server.listen(0, r))
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

// Sessions are created directly (SIWE login is covered by the integration tests); the wallet session goes through the API.
async function user() {
  const id = newId('usr')
  const token = randomToken()
  await query('insert into users (id, wallet_address) values ($1, $2)', [id, `loadpay-${id}`])
  await query(`insert into sessions (token_hash, user_id, expires_at) values ($1, $2, now() + interval '1 hour')`, [sha256(token), id])
  const cookie = `hf_session=${token}`
  const headers = { cookie, 'content-type': 'application/json', origin: 'http://localhost:3000' }
  const mindId = (await (await fetch(`${base}/v1/minds`, { method: 'POST', headers, body: JSON.stringify({ templateId: 'payments-mind', name: 'Load payments' }) })).json()).mind.id as string
  const g = fakeWallet.grant({ caps: { USDT: '1000000' }, fund: { USDT: '1000000' } })
  const w = await fetch(`${base}/v1/minds/${mindId}/wallet`, { method: 'POST', headers, body: JSON.stringify(g.body) })
  if (w.status !== 201) throw new Error(`wallet: ${w.status} ${await w.text()}`)
  // Payments, each made by a run whose events say who approved it (half by the owner's card, half by a rule).
  const runId = `run_loadpay_${randomBytes(4).toString('hex')}`
  await query(`insert into runs (id, mind_id, status) values ($1, $2, 'finished')`, [runId, mindId])
  for (let i = 0; i < PAYMENTS_PER_MIND; i++) {
    const pay = newId('pay')
    await query(`insert into wallet_payments (id, mind_id, to_account, token, amount_units, chain_id, status, tx_hash, message) values ($1, $2, $3, 'USDT', $4, 11142220, $5, $6, $7)`,
      [pay, mindId, randomAddress().toLowerCase(), (10_000 * (i + 1)).toString(), i % 5 ? 'sent' : 'limit_exceeded', i % 5 ? `0x${randomBytes(32).toString('hex')}` : null, i % 5 ? null : 'spend limit, "over" the cap, refused'])
    const call = `c${i}`
    const seq = i * 2
    await query('insert into run_events (run_id, seq, type, payload, ts) values ($1, $2, $3, $4, now()), ($1, $5, $6, $7, now())', [runId, seq + 1,
      i % 2 ? 'tool.approval_required' : 'tool.called', i % 2 ? { toolCallId: call } : { toolCallId: call, approvedBy: 'rule' }, seq + 2, 'tool.result', { toolCallId: call, result: { paymentId: pay } }])
  }
  return { cookie, mindId, address: g.address, walletToken: issueWalletToken(id, mindId), stored: PAYMENTS_PER_MIND, sentUnits: 0n }
}

const users = await Promise.all(Array.from({ length: VUS }, user))
const latencies: Record<string, number[]> = { send_payment: [], refused: [], csv: [], xlsx: [] }
let errors = 0
const fail = (what: string) => { if (errors++ < 5) console.error(what) }
async function timed(name: string, f: () => Promise<boolean>) {
  const t = performance.now()
  try { if (!(await f())) fail(`${name}: wrong answer`) } catch (e) { fail(`${name}: ${e instanceof Error ? e.message : e}`) }
  latencies[name].push(performance.now() - t)
}

const until = Date.now() + DURATION_S * 1000
const started = Date.now()
await Promise.all(users.map(async (u, n) => {
  const engineHeaders = { 'x-engine-key': ENGINE_KEY, 'x-wallet-token': u.walletToken, 'content-type': 'application/json' }
  const pay = (body: unknown) => fetch(`${base}/internal/v1/wallet/send_payment`, { method: 'POST', headers: engineHeaders, body: JSON.stringify(body) })
  let i = n
  while (Date.now() < until) {
    i++
    // Several payments from one Mind at once, as a split bill approved in a row would send them.
    await Promise.all(Array.from({ length: PARALLEL }, (_, k) => timed('send_payment', async () => {
      const amount = `0.${String(((i * PARALLEL + k) % 99) + 1).padStart(2, '0')}`
      const r = await pay({ to: randomAddress(), amount, token: 'USDT' })
      const b = await r.json()
      u.stored++
      if (b.status === 'sent') u.sentUnits += units(amount)
      return r.status === 200 && b.status === 'sent' && /^0x[0-9a-f]{64}$/.test(b.txHash) && b.amount === amount.replace(/0+$/, '')
    })))
    if (i % 4 === 0) await timed('refused', async () => {
      const r = await pay({ to: randomAddress(), amount: '0.01', token: 'USDC' })
      const b = await r.json()
      u.stored++
      return r.status === 200 && b.status === 'not_allowed' && !b.txHash
    })
    if (i % 3 === 0) await timed('csv', async () => {
      const r = await fetch(`${base}/v1/minds/${u.mindId}/payments.csv`, { headers: { cookie: u.cookie } })
      const lines = (await r.text()).trimEnd().split('\r\n')
      return r.status === 200 && lines.length === u.stored + 1 && lines.filter((l) => l.includes(',your rule,')).length === PAYMENTS_PER_MIND / 2
    })
    if (i % 3 === 1) await timed('xlsx', async () => {
      const r = await fetch(`${base}/v1/minds/${u.mindId}/payments.xlsx`, { headers: { cookie: u.cookie } })
      const buf = Buffer.from(await r.arrayBuffer())
      // A zip (PK) holding one row per payment plus the header.
      return r.status === 200 && buf.subarray(0, 2).toString() === 'PK' && (buf.toString('latin1').match(/<row r="/g)?.length ?? 0) === u.stored + 1
    })
  }
}))
const seconds = (Date.now() - started) / 1000
const pct = (xs: number[], p: number) => xs.slice().sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor((p / 100) * xs.length))]?.toFixed(1)
for (const [name, xs] of Object.entries(latencies)) {
  console.log(`${name}: ${xs.length} requests, ${(xs.length / seconds).toFixed(1)}/s, p50 ${pct(xs, 50)} ms, p95 ${pct(xs, 95)} ms, max ${pct(xs, 100)} ms`)
}
// Every sent payment left the wallet exactly once, and every attempt was stored once.
let wrongBalances = 0
let wrongRows = 0
for (const u of users) {
  if (fakeWallet.balanceOf(u.address, 'USDT') !== units('1000000') - u.sentUnits) wrongBalances++
  const [{ n }] = await query<{ n: number }>('select count(*)::int as n from wallet_payments where mind_id = $1', [u.mindId])
  if (n !== u.stored) wrongRows++
}
console.log(`VUs: ${VUS}, ${seconds.toFixed(1)} s; errors: ${errors}; wallets with a wrong balance: ${wrongBalances}; Minds with a wrong number of stored payments: ${wrongRows}`)

await query(`delete from users where wallet_address like 'loadpay-%'`)
server.close()
engine.close()
await pool.end()
process.exit(errors || wrongBalances || wrongRows || Object.values(latencies).some((xs) => !xs.length) ? 1 : 0)
