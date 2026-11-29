// Payment tools (#42) against a fake backend: headers, bodies, errors. No network, LLM or database.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import { toolRegistry } from '../src/tools.ts'
import { WALLET_KEY, walletContext } from '../src/wallet.ts'

const TOKEN = 'wt_test.abc'
const SHOP = '0x5b0b000000000000000000000000000000005b0b'
const STRANGER = '0x5742000000000000000000000000000000005742'
const MIND = '0x0a1a000000000000000000000000000000000a1a'
const TX = '0x' + 'ab'.repeat(32)
const seen: { method: string; url: string; headers: IncomingMessage['headers']; body: string }[] = []
const backend = createServer(async (req, res) => {
  let body = ''
  for await (const c of req) body += c
  seen.push({ method: req.method!, url: req.url!, headers: req.headers, body })
  const send = (status: number, json: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(json))
  if (req.headers['x-wallet-token'] === 'wt_expired') return send(401, { error: 'wallet_token_expired' })
  const json = body ? JSON.parse(body) : {}
  if (req.url === '/internal/v1/wallet/send_payment') {
    const { to, amount, token } = json
    if (to === STRANGER) return send(200, { paymentId: 'p2', status: 'limit_exceeded', to, amount, token, message: 'over the daily USDT spend limit of this session' })
    return send(200, { paymentId: 'p1', status: 'sent', to, amount, token, txHash: TX, explorer: `https://sepolia.celoscan.io/tx/${TX}` })
  }
  if (req.url === '/internal/v1/wallet/balance') return send(200, { address: MIND, chainId: 11142220, native: { symbol: 'CELO', amount: '0.5' }, balances: [{ symbol: 'USDT', amount: '9.75' }, { symbol: 'USDC', amount: '0' }] })
  if (req.url?.startsWith('/internal/v1/wallet/payments')) return send(200, { payments: [{ paymentId: 'p1', status: 'sent', to: SHOP, amount: '0.01', token: 'USDT', txHash: TX, at: '2026-11-05T00:00:00.000Z' }] })
  if (req.url === '/internal/v1/wallet/x402_fetch') {
    if (Number(json.maxAmount) < 0.05) return send(200, { paid: false, status: 402, reason: 'price 0.05 USDC is above maxAmount', price: { amount: '0.05', token: 'USDC', payTo: SHOP } })
    return send(200, { paid: true, status: 200, price: { amount: '0.05', token: 'USDC', payTo: SHOP }, paymentId: 'p3', txHash: TX, contentType: 'application/json', body: '{"ok":true}' })
  }
  if (req.url === '/internal/v1/wallet/fx_quote') return send(200, { status: 'quoted', sell: { token: json.sell, amount: json.amount }, buy: { token: json.buy, amount: '16250' }, fee: '0.01', rate: 16250, chain: 'Celo', canSwap: false, reason: 'quotes come from Celo mainnet; swaps settle there only' })
  if (req.url === '/internal/v1/wallet/fx_swap') return send(409, { status: 'refused', reason: 'mainnet_only' })
  if (req.url === '/internal/v1/wallet/bridge_quote') return send(200, { status: 'quoted', from: { chain: 'celo', token: json.token, amount: json.amount }, to: { chainId: 8453, token: 'USDC', amount: '9.9', minAmount: '9.85', recipient: MIND }, via: 'stargate', seconds: 60, feesUsd: '0.10', canSend: false })
  if (req.url === '/internal/v1/wallet/bridge_send') return send(409, { status: 'refused', reason: 'bridge not on the session allowlist' })
  if (req.url === '/internal/v1/wallet/topup_credits') return send(200, { status: 'sent', amount: json.amount, token: json.token, account: '0x0000000000000000000000000000000000000001', txHash: TX })
  send(404, { error: 'not_found' })
})

before(async () => {
  await new Promise<void>((r) => backend.listen(0, '127.0.0.1', r))
  process.env.BACKEND_URL = `http://127.0.0.1:${(backend.address() as AddressInfo).port}`
  process.env.ENGINE_API_KEY ??= 'engine-key-for-tests'
})
after(() => new Promise<void>((r) => backend.close(() => r())))

const ctx = (token?: string) => ({ requestContext: { get: (k: string) => (k === WALLET_KEY ? walletContext(token) : undefined) } })
const run = (tool: keyof typeof toolRegistry, input: unknown, token?: string) => toolRegistry[tool].execute!(input as any, ctx(token) as any) as Promise<any>
const lastBody = () => JSON.parse(seen.at(-1)!.body)

test('send_payment posts to the backend with the engine key and the wallet token', async () => {
  const out = await run('send_payment', { to: SHOP, amount: '0.01', token: 'USDT' }, TOKEN)
  assert.deepEqual([out.status, out.to, out.amount, out.token, out.txHash], ['sent', SHOP, '0.01', 'USDT', TX])
  const call = seen.at(-1)!
  assert.equal(call.method, 'POST')
  assert.equal(call.url, '/internal/v1/wallet/send_payment')
  assert.equal(call.headers['x-wallet-token'], TOKEN)
  assert.equal(call.headers['x-engine-key'], process.env.ENGINE_API_KEY)
  assert.deepEqual(lastBody(), { to: SHOP, amount: '0.01', token: 'USDT' })
  await run('send_payment', { to: SHOP, amount: '1.5', token: 'USDC', purpose: 'LH-2291' }, TOKEN)
  assert.deepEqual(lastBody(), { to: SHOP, amount: '1.5', token: 'USDC', purpose: 'LH-2291' })
})

test('a refusal by the wallet session is a result with no txHash, not a thrown error', async () => {
  const out = await run('send_payment', { to: STRANGER, amount: '0.01', token: 'USDT' }, TOKEN)
  assert.equal(out.status, 'limit_exceeded')
  assert.equal(out.txHash, undefined)
  assert.match(out.message, /spend limit/)
})

test('get_balance and list_payments read the backend', async () => {
  const bal = await run('get_balance', {}, TOKEN)
  assert.deepEqual([bal.address, bal.balances[0]], [MIND, { symbol: 'USDT', amount: '9.75' }])
  const { payments, count } = await run('list_payments', { limit: 5 }, TOKEN)
  assert.equal(payments[0].txHash, TX)
  assert.equal(count, 1)
  assert.equal(seen.at(-1)!.url, '/internal/v1/wallet/payments?limit=5')
})

test('without a wallet token the money tools answer "no wallet yet" and never call the backend', async () => {
  const before = seen.length
  for (const [tool, input] of [
    ['send_payment', { to: SHOP, amount: '0.01', token: 'USDT' }], ['get_balance', {}], ['list_payments', {}],
    ['pay_x402', { url: 'https://api.example/data', method: 'GET', maxAmount: '0.05' }], ['fx_quote', { sell: 'USDT', buy: 'IDRX', amount: '1' }],
    ['bridge_quote', { token: 'USDC', amount: '10', toChain: 'base' }], ['topup_credits', { amount: '5', token: 'USDT' }],
  ] as const) {
    await assert.rejects(run(tool, input), /no wallet yet/, tool)
  }
  assert.equal(seen.length, before)
})

test('backend errors surface with their code', async () => {
  await assert.rejects(run('get_balance', {}, 'wt_expired'), /401 wallet_token_expired/)
})

test('after a send_payment error, the next one in the same request is answered without an approval card', async () => {
  const before = toolRegistry.send_payment.beforeApproval!
  const input = { to: SHOP as `0x${string}`, amount: '0.01', token: 'USDT' }
  // One request context per request, holding its wallet Map, as src/server.ts builds it.
  const request = (token: string) => ({ requestContext: new Map<string, unknown>([[WALLET_KEY, walletContext(token)]]) })
  const hook = (c: any) => before(input, { toolCallId: 't1', toolName: 'send_payment', requestContext: Object.fromEntries(c.requestContext.entries()) })
  // Same request: a failed payment marks its own wallet Map, which beforeApproval reads through the plain view.
  const failing = request('wt_expired') as any
  assert.equal(await hook(failing), undefined, 'first payment goes to approval')
  await assert.rejects(toolRegistry.send_payment.execute!(input as any, failing), /401/)
  const out: any = await hook(failing)
  assert.equal(out?.proceed, false)
  assert.equal(out?.output.status, 'failed')
  assert.match(out?.output.message, /already failed/)
  // A new request starts clean, and a sent payment never blocks the next one.
  assert.equal(await hook(request(TOKEN)), undefined)
  const ok = request(TOKEN) as any
  await toolRegistry.send_payment.execute!(input as any, ok)
  assert.equal(await hook(ok), undefined)
})

test('bad amounts and addresses never reach the backend', async () => {
  const validate = (input: unknown) => toolRegistry.send_payment.inputSchema!['~standard'].validate(input) as any
  for (const amount of ['0', '0.0', '-1', '1e3', '0.01 USDT', '0.0000001', '1234567890']) assert.ok((await validate({ to: SHOP, amount, token: 'USDT' })).issues?.length, amount)
  for (const to of ['shop.testnet', '0x1234', SHOP + '00', 'alice.eth']) assert.ok((await validate({ to, amount: '0.01', token: 'USDT' })).issues?.length, to)
  assert.ok(!(await validate({ to: SHOP, amount: '0.01', token: 'USDT' })).issues)
  assert.ok(!(await validate({ to: SHOP, amount: '1.123456' })).issues, '6 decimals, USDT by default')
  // Mixed case is an EIP-55 checksum: a valid one passes, a broken one (or all capitals) is refused.
  assert.ok(!(await validate({ to: '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed', amount: '1' })).issues)
  assert.ok((await validate({ to: '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAeD', amount: '1' })).issues?.length, 'wrong checksum')
})

test('every tool that moves money waits for approval; quotes and lookups do not', () => {
  for (const t of ['send_payment', 'market_hire', 'pay_x402', 'fx_swap', 'bridge_send', 'topup_credits'] as const) assert.equal(toolRegistry[t].requireApproval, true, t)
  for (const t of ['get_balance', 'list_payments', 'check_address', 'check_transfer', 'market_search', 'fx_quote', 'bridge_quote', 'split_amount'] as const) assert.notEqual((toolRegistry[t] as { requireApproval?: boolean }).requireApproval, true, t)
})

test('pay_x402 passes the owner\'s maxAmount to the backend; a price above it comes back unpaid; secrets never go out', async () => {
  const paid = await run('pay_x402', { url: 'https://api.example/data', method: 'GET', maxAmount: '0.05' }, TOKEN)
  assert.equal(seen.at(-1)!.url, '/internal/v1/wallet/x402_fetch')
  assert.deepEqual(lastBody(), { url: 'https://api.example/data', method: 'GET', maxAmount: '0.05' })
  assert.deepEqual([paid.paid, paid.price.amount, paid.body], [true, '0.05', '{"ok":true}'])
  const over = await run('pay_x402', { url: 'https://api.example/data', method: 'GET', maxAmount: '0.01' }, TOKEN)
  assert.equal(over.paid, false)
  const before = seen.length
  const secret = await run('pay_x402', { url: 'https://api.example/data', method: 'POST', body: '{"key":"{{secrets.API}}"}', maxAmount: '0.05' }, TOKEN)
  assert.deepEqual([secret.paid, secret.status], [false, 400])
  assert.equal(seen.length, before, 'refused before any call')
})

test('fx_quote, fx_swap, bridge_quote, bridge_send and topup_credits call their backend routes; a 409 is an answer', async () => {
  const q = await run('fx_quote', { sell: 'USDT', buy: 'IDRX', amount: '1' }, TOKEN)
  assert.equal(seen.at(-1)!.url, '/internal/v1/wallet/fx_quote')
  assert.deepEqual([q.buy.amount, q.canSwap], ['16250', false])
  const swap = await run('fx_swap', { sell: 'USDT', buy: 'IDRX', amount: '1' }, TOKEN)
  assert.deepEqual([swap.status, swap.reason], ['refused', 'mainnet_only'], 'a 409 is an answer, not a thrown error')
  const b = await run('bridge_quote', { token: 'USDC', amount: '10', toChain: 'base' }, TOKEN)
  assert.deepEqual(lastBody(), { token: 'USDC', amount: '10', toChain: 'base' })
  assert.deepEqual([b.to.minAmount, b.canSend], ['9.85', false])
  assert.equal((await run('bridge_send', { token: 'USDC', amount: '10', toChain: 'base' }, TOKEN)).status, 'refused')
  const t = await run('topup_credits', { amount: '5', token: 'USDT' }, TOKEN)
  assert.equal(seen.at(-1)!.url, '/internal/v1/wallet/topup_credits')
  assert.deepEqual([t.status, t.amount, t.token], ['sent', '5', 'USDT'])
})
