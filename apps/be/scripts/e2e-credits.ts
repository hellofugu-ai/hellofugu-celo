// End-to-end check of pay as you go against a running backend + engine and the real chain:
// SIWE sign-in -> make a Mind -> chat once -> the run's cost is charged on chain from the owner's credits.
// Usage: E2E_PRIVATE_KEY=0x… [API=http://localhost:4000] [ORIGIN=http://localhost:3000] node --import tsx scripts/e2e-credits.ts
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

const started = Date.now()
const chat = await call('POST', `/minds/${mindId}/chat`, { message: 'Hi! In one short sentence, what can you help me with?' })
console.log('chat status', chat.status)
const text = await chat.text()
const events = text.split('\n').filter((l) => l.startsWith('data: ')).map((l) => { try { return JSON.parse(l.slice(6)) } catch { return null } }).filter(Boolean)
const finished = events.find((e: { type: string }) => e.type === 'run.finished')
const reply = events.filter((e: { type: string }) => e.type === 'text.delta').map((e: { delta?: string; text?: string }) => e.delta ?? e.text ?? '').join('')
const verified = events.find((e: { type: string }) => e.type === 'run.verified')
console.log('reply', JSON.stringify(reply.slice(0, 200)))
console.log('run', finished?.runId, 'model', finished?.model, 'usage', JSON.stringify(finished?.usage), 'costUsd', finished?.costUsd, 'verified', verified?.verification?.status ?? verified?.status, `${Math.round((Date.now() - started) / 1000)}s`)
if (!finished) console.log('events', JSON.stringify(events.slice(-3)).slice(0, 600))

// The charge is sent by the biller in the background: wait for it.
let charge: { status: string; chargedUsd: string; txHash?: string; explorer?: string } | undefined
for (let i = 0; i < 30; i++) {
  await new Promise((r) => setTimeout(r, 3000))
  const h = await json(await call('GET', '/credits/history'))
  charge = h.charges?.find((c: { runId: string }) => c.runId === finished?.runId)
  if (charge?.status === 'charged' || charge?.status === 'skipped') break
}
console.log('charge', JSON.stringify(charge))
if (charge?.txHash) {
  const rpc = createPublicClient({ transport: http(chain.rpcUrl) })
  const r = await rpc.getTransactionReceipt({ hash: charge.txHash as Hex })
  console.log('charge tx status', r.status, 'to', getAddress(r.to!), 'block', r.blockNumber)
}
await new Promise((r) => setTimeout(r, 4000))
const after = (await json(await call('GET', '/credits'))).credits
console.log('credits after', after?.balanceUsd, 'cap left', after?.remainingTodayUsd)
