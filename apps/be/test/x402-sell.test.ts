// The paid API for Self-verified agents (src/x402Sell.ts), end to end against a fake x402 facilitator: no Self
// signature -> 401; a signature the Self check refuses -> 401; verified, no payment -> 402 with the price; a payment the
// facilitator refuses -> 402 and nothing settled; a valid one -> the price, settled once, with the receipt. The Self
// signature is real (the SDK's SelfAgent, as a Mind signs it in src/identity.ts); only its on-chain lookup is replaced
// by a check that recovers the signer from the same message the verifier builds. Also Textile's live answer shape.
// Run: bun run test (needs `docker compose up -d postgres`).
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import { randomBytes } from 'node:crypto'
import { SelfAgent, computeSigningMessage } from '@selfxyz/agent-sdk'
import { generatePrivateKey } from 'viem/accounts'
import { hashMessage, recoverAddress, type Hex } from 'viem'

const API_KEY = 'x402-test-key'
const PAY_TO = '0x6C96Ada0D740C1fb6b41b7DFF2d071c1B641337d'
let verifyAnswer: Record<string, unknown> = { isValid: true, payer: '0x1111111111111111111111111111111111111111' }
const facilitatorCalls: { path: string; key: string; body: any }[] = []
const facilitator = createServer((req: IncomingMessage, res) => {
  let raw = ''
  req.on('data', (c) => (raw += c))
  req.on('end', () => {
    facilitatorCalls.push({ path: req.url ?? '', key: String(req.headers['x-api-key'] ?? ''), body: JSON.parse(raw || '{}') })
    const out = req.url === '/verify' ? verifyAnswer
      : req.url === '/settle' ? { success: true, transaction: '0xabc0000000000000000000000000000000000000000000000000000000000def', network: 'eip155:11142220', payer: '0x1111111111111111111111111111111111111111' }
      : {}
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(out))
  })
})
await new Promise<void>((r) => facilitator.listen(0, r))
process.env.X402_FACILITATOR_URL = `http://127.0.0.1:${(facilitator.address() as AddressInfo).port}`
process.env.X402_API_KEY = API_KEY
process.env.X402_PAY_TO = PAY_TO
process.env.ENGINE_URL = 'http://127.0.0.1:1'
process.env.ENGINE_API_KEY = 'x402-test-engine-key'
process.env.DATABASE_URL ??= 'postgresql://hellofugu:hellofugu-dev-only@localhost:55432/hellofugu'
process.env.SECRETS_MASTER_KEY = randomBytes(32).toString('base64')
delete process.env.CHAIN
delete process.env.BILLER_PRIVATE_KEY

const { server } = await import('../src/server.ts')
const { pool } = await import('../src/db.ts')
const { setSellDeps, FX_QUOTE_PATH } = await import('../src/x402Sell.ts')

// The on-chain part of Self's check, replaced: the signer must be a registered agent. Recovers the signer from the
// message the SDK's verifier builds, so a header or body the buyer signed differently fails here too.
const registered = new Set<string>()
setSellDeps({
  async checkSelf({ signature, timestamp, method, url, body }) {
    const signer = await recoverAddress({ hash: hashMessage({ raw: computeSigningMessage(timestamp, method, url, body) as Hex }), signature: signature as Hex }).catch(() => '')
    return registered.has(signer.toLowerCase()) ? { valid: true, agentId: 107n, agentAddress: signer } : { valid: false, error: 'Agent not verified on-chain' }
  },
  async quote(b) {
    return { status: 'quoted' as const, sell: { token: b.sell, amount: b.amount }, buy: { token: b.buy, amount: '1440.84' }, fee: '0.0002', rate: 1440.84, source: 'Textile FX', chain: 'Celo mainnet (price only)', canSwap: false }
  },
})

let base = ''
before(async () => { await new Promise<void>((r) => server.listen(0, r)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}` })
after(async () => {
  await new Promise<void>((r) => server.close(() => r()))
  await new Promise<void>((r) => facilitator.close(() => r()))
  await pool.end()
})

const ask = JSON.stringify({ sell: 'USDT', buy: 'cNGN', amount: '1' })
async function call(agent: SelfAgent | null, extra: Record<string, string> = {}) {
  const url = `${base}${FX_QUOTE_PATH}`
  const signed = agent ? await agent.signRequest('POST', url, ask) : {}
  return fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...signed, ...extra }, body: ask })
}
const payment = Buffer.from(JSON.stringify({ x402Version: 2, payload: { signature: '0xsig', authorization: {} } })).toString('base64')

test('no Self signature: 401 self_agent_required, and nothing reaches the facilitator', async () => {
  const res = await call(null)
  assert.equal(res.status, 401)
  assert.equal((await res.json()).error, 'self_agent_required')
  assert.equal(facilitatorCalls.length, 0)
})

test('a Self signature from an agent that is not registered: 401 self_agent_not_verified', async () => {
  const res = await call(new SelfAgent({ privateKey: generatePrivateKey(), network: 'testnet' }))
  assert.equal(res.status, 401)
  assert.equal((await res.json()).error, 'self_agent_not_verified')
})

test('a verified agent without a payment gets the price as an x402 v2 challenge, to X402_PAY_TO', async () => {
  const agent = new SelfAgent({ privateKey: generatePrivateKey(), network: 'testnet' })
  registered.add(agent.address.toLowerCase())
  const res = await call(agent)
  assert.equal(res.status, 402)
  const challenge = JSON.parse(Buffer.from(res.headers.get('payment-required') ?? '', 'base64').toString('utf8'))
  assert.equal(challenge.x402Version, 2)
  const [req] = challenge.accepts
  assert.equal(req.network, 'eip155:11142220')
  assert.equal(req.asset, '0x01C5C0122039549AD1493B8220cABEdD739BC44E', 'USDC on Celo Sepolia')
  assert.equal(req.amount, '10000', '$0.01 in 6 decimals')
  assert.equal(req.payTo, PAY_TO)
  assert.deepEqual(req.extra, { name: 'USDC', version: '2' })
  assert.equal(facilitatorCalls.length, 0)
})

test('a payment the facilitator refuses: 402 payment_invalid, never settled', async () => {
  const agent = new SelfAgent({ privateKey: generatePrivateKey(), network: 'testnet' })
  registered.add(agent.address.toLowerCase())
  verifyAnswer = { isValid: false, invalidReason: 'insufficient_funds' }
  try {
    const res = await call(agent, { 'payment-signature': payment })
    assert.equal(res.status, 402)
    assert.deepEqual(await res.json().then((j) => [j.error, j.reason]), ['payment_invalid', 'insufficient_funds'])
    assert.deepEqual(facilitatorCalls.map((c) => c.path), ['/verify'])
  } finally {
    verifyAnswer = { isValid: true }
    facilitatorCalls.length = 0
  }
})

test('a verified agent that pays gets the price and the receipt; settled once, with the API key', async () => {
  const agent = new SelfAgent({ privateKey: generatePrivateKey(), network: 'testnet' })
  registered.add(agent.address.toLowerCase())
  const res = await call(agent, { 'payment-signature': payment })
  assert.equal(res.status, 200, await res.clone().text())
  const body = await res.json()
  assert.equal(body.status, 'quoted')
  assert.equal(body.buy.amount, '1440.84')
  assert.equal(body.selfAgentId, '107')
  const receipt = JSON.parse(Buffer.from(res.headers.get('payment-response') ?? '', 'base64').toString('utf8'))
  assert.equal(receipt.transaction, '0xabc0000000000000000000000000000000000000000000000000000000000def')
  assert.deepEqual(facilitatorCalls.map((c) => c.path), ['/verify', '/settle'])
  assert.equal(facilitatorCalls[0].key, '', '/verify is open: no key sent')
  assert.equal(facilitatorCalls[1].key, API_KEY)
  assert.equal(facilitatorCalls[1].body.paymentRequirements.payTo, PAY_TO)
  assert.equal(facilitatorCalls[1].body.paymentPayload.x402Version, 2)
  facilitatorCalls.length = 0
})

test("Textile's live /rfq/preview answer (amounts straight in data) is read as a quote, not no_quote", async () => {
  const { quoteFx } = await import('../src/agentTools.ts')
  const realFetch = globalThis.fetch
  // The answer Textile gave on 2 Dec 2026 for 1 USD₮ -> cNGN on Celo mainnet.
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => String(input).includes('textilecredit.com/v2/rfq/preview')
    ? new Response(JSON.stringify({ data: { status: 'preview', sellAmount: '1000000', buyAmount: '1440845137', feeAmount: '199', takerPays: '1000000', availableSellAmount: '4058523' } }), { status: 200 })
    : realFetch(input, init)) as typeof fetch
  try {
    const q = await quoteFx({ sell: 'USDT', buy: 'cNGN', amount: '1' })
    assert.equal(q.status, 'quoted')
    if (q.status !== 'quoted') return
    assert.equal(q.buy.amount, '1440.845137')
    assert.equal(q.fee, '0.000199')
    assert.deepEqual(q.available, { token: 'USDT', amount: '4.058523' })
  } finally {
    globalThis.fetch = realFetch
  }
})
