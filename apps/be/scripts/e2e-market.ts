// End-to-end check of hiring a marketplace agent from a chat, against a running backend + engine and the real chain:
// SIWE sign-in -> a General Assistant Mind -> connect an Altana session (granted beforehand, see spikes/02-altana)
// -> ask the Mind to get a profile from the buy marketplace -> it asks to approve market_hire -> approve -> it pays
// over x402 from the Altana wallet and answers with the data.
// Usage: E2E_PRIVATE_KEY=0x… E2E_SESSION_STATE=<spike state file> node --import tsx scripts/e2e-market.ts
import { readFileSync } from 'node:fs'
import type { Hex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { createSiweMessage } from 'viem/siwe'

const API = process.env.API ?? 'http://localhost:4000'
const ORIGIN = process.env.ORIGIN ?? 'http://localhost:3000'
const account = privateKeyToAccount(process.env.E2E_PRIVATE_KEY as Hex)
const state = JSON.parse(readFileSync(process.env.E2E_SESSION_STATE!, 'utf8'))
let cookie = ''

async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(`${API}/v1${path}`, { method, headers: { origin: ORIGIN, ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
  const set = res.headers.get('set-cookie')
  if (set) cookie = set.split(';')[0]
  return res
}
const events = async (res: Response) => (await res.text()).split('\n').filter((l) => l.startsWith('data: ')).map((l) => { try { return JSON.parse(l.slice(6)) } catch { return null } }).filter(Boolean)

const ch = await (await call('POST', '/auth/challenge', {})).json()
const message = createSiweMessage({ address: account.address, chainId: ch.chainId, domain: ch.domain, nonce: ch.nonce, uri: ch.uri, version: '1', statement: ch.statement, issuedAt: new Date(), expirationTime: new Date(Date.now() + 300_000) })
console.log('login', (await call('POST', '/auth/login', { message, signature: await account.signMessage({ message }) })).status)

const made = await (await call('POST', '/minds', { templateId: 'general-assistant', name: `Market${Date.now() % 10000}` })).json()
const mindId = made.mind?.id ?? made.mind?.mindId ?? made.mindId
console.log('mind', mindId)

const session = JSON.parse(state.session3Serialized)
const connected = await call('POST', `/minds/${mindId}/wallet`, { address: session.walletAddress, sessionPrivateKey: state.session3, session })
const wallet = await connected.json()
console.log('wallet connect', connected.status, wallet.wallet?.address ?? JSON.stringify(wallet), 'caps', JSON.stringify(wallet.wallet?.session?.spendCaps))

const ask = 'Use the agent marketplace to fetch the Instagram profile of the account "celoorg". You may pay at most 0.01 USD for it. Then tell me its follower count.'
let evs = await events(await call('POST', `/minds/${mindId}/chat`, { message: ask }))
const tools = (list: any[]) => list.filter((e) => e.type === 'tool.called' || e.type === 'tool.approval_required').map((e) => `${e.type}:${e.tool}`)
console.log('first run tools', JSON.stringify(tools(evs)))
const asked = evs.find((e: any) => e.type === 'tool.approval_required')
if (!asked) {
  console.log('no approval asked; reply:', evs.filter((e: any) => e.type === 'text.delta').map((e: any) => e.delta ?? e.text ?? '').join('').slice(0, 400))
  process.exit(1)
}
console.log('approval for', asked.tool, JSON.stringify(asked.args).slice(0, 300))
evs = await events(await call('POST', `/runs/${asked.runId}/approve`, { toolCallId: asked.toolCallId }))
const result = evs.find((e: any) => (e.type === 'tool.result' || e.type === 'tool.error') && e.tool === asked.tool)
console.log('tool result', JSON.stringify(result?.result ?? result).slice(0, 500))
console.log('reply', evs.filter((e: any) => e.type === 'text.delta').map((e: any) => e.delta ?? e.text ?? '').join('').slice(0, 400))
const pays = await (await call('GET', `/minds/${mindId}/wallet/payments?limit=5`)).json()
console.log('payments', JSON.stringify(pays.payments?.slice(0, 2)))
