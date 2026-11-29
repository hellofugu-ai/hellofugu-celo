// End-to-end check of pay as you go against a running backend + engine and the real chain:
// SIWE sign-in -> make a Mind -> chat CHATS times -> the runs' costs are settled on chain from the owner's credits, in
// one batched Credits.charge when they fit (start the backend with a low SETTLE_MIN_CREDITS to see it settle quickly).
// Usage: E2E_PRIVATE_KEY=0x… [CHATS=1] [API=http://localhost:4000] [ORIGIN=http://localhost:3000] node --import tsx scripts/e2e-credits.ts
import { createPublicClient, http, getAddress, type Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { createSiweMessage } from 'viem/siwe'

const API = process.env.API ?? 'http://localhost:4000'
const ORIGIN = process.env.ORIGIN ?? 'http://localhost:3000'
const account = privateKeyToAccount(process.env.E2E_PRIVATE_KEY as Hex)
let cookie = ''

async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(`${API}/v1${path}`, { method, headers: { origin: ORIGIN, ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
  const set = res.headers.get('set-cookie')
  if (set) cookie = set.split(';')[0]
  return res
}
const json = async (res: Response) => { const t = await res.text(); try { return JSON.parse(t) } catch { return t } }

const chain = (await json(await call('GET', '/chain'))).chain
console.log('chain', chain.name, chain.chainId, 'credits', chain.contracts?.credits)
const ch = await json(await call('POST', '/auth/challenge', {}))
const message = createSiweMessage({ address: account.address, chainId: ch.chainId, domain: ch.domain, nonce: ch.nonce, uri: ch.uri, version: '1', statement: ch.statement, issuedAt: new Date(), expirationTime: new Date(Date.now() + 300_000) })
const login = await call('POST', '/auth/login', { message, signature: await account.signMessage({ message }) })
console.log('login', login.status, JSON.stringify(await json(login)))

const before = (await json(await call('GET', '/credits'))).credits
console.log('credits before', before?.balanceUsd, 'cap left', before?.remainingTodayUsd)

const templates = await json(await call('GET', '/templates'))
const template = (templates.templates ?? templates)[0]
const made = await json(await call('POST', '/minds', { templateId: template.templateId ?? template.id, name: `E2E${Date.now() % 100000}` }))
const mindId = made.mind?.mindId ?? made.mindId ?? made.mind?.id
console.log('mind', mindId, made.mind?.name ?? '')

const runIds: string[] = []
for (let n = 0; n < Number(process.env.CHATS ?? 1); n++) {
  const started = Date.now()
  const chat = await call('POST', `/minds/${mindId}/chat`, { message: 'Hi! In one short sentence, what can you help me with?' })
  console.log('chat status', chat.status)
  const text = await chat.text()
  const events = text.split('\n').filter((l) => l.startsWith('data: ')).map((l) => { try { return JSON.parse(l.slice(6)) } catch { return null } }).filter(Boolean)
  const finished = events.find((e: { type: string }) => e.type === 'run.finished')
  const reply = events.filter((e: { type: string }) => e.type === 'text.delta').map((e: { delta?: string; text?: string }) => e.delta ?? e.text ?? '').join('')
  const verified = events.find((e: { type: string }) => e.type === 'run.verified')
  console.log('reply', JSON.stringify(reply.slice(0, 120)))
  console.log('run', finished?.runId, 'model', finished?.model, 'usage', JSON.stringify(finished?.usage), 'costUsd', finished?.costUsd, 'verified', verified?.verification?.status ?? verified?.status, `${Math.round((Date.now() - started) / 1000)}s`)
  if (!finished) { console.log('events', JSON.stringify(events.slice(-3)).slice(0, 600)); break }
  runIds.push(finished.runId)
}

// Charges are settled by the biller in the background: wait until every run's charge is settled.
type Charge = { runId: string; status: string; chargedUsd: string; free?: boolean; txHash?: string; explorer?: string }
let charges: Charge[] = []
for (let i = 0; i < 40; i++) {
  await new Promise((r) => setTimeout(r, 3000))
  const h = await json(await call('GET', '/credits/history'))
  charges = (h.charges ?? []).filter((c: Charge) => runIds.includes(c.runId))
  if (charges.length === runIds.length && charges.every((c) => c.status === 'charged' || c.status === 'skipped')) break
}
for (const c of charges) console.log('charge', JSON.stringify(c))
const txs = [...new Set(charges.map((c) => c.txHash).filter(Boolean))] as string[]
console.log(`${charges.length} charges settled in ${txs.length} transaction(s)`)
const rpc = createPublicClient({ transport: http(chain.rpcUrl) })
for (const tx of txs) {
  const r = await rpc.getTransactionReceipt({ hash: tx as Hex })
  console.log('settlement tx', tx, 'status', r.status, 'to', getAddress(r.to!), 'gasUsed', r.gasUsed, 'block', r.blockNumber)
}
await new Promise((r) => setTimeout(r, 4000))
const after = (await json(await call('GET', '/credits'))).credits
console.log('credits after', after?.balanceUsd, 'pending', after?.pendingUsd, 'cap left', after?.remainingTodayUsd)
