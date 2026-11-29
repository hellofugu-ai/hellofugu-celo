// Prompt tests for the money skills on Celo (agent-market, fx-corridors, credits, paid-requests, invoice) against real
// NEAR AI Cloud and the local Postgres. One fake server stands in for the wallet, mail and marketplace routes and for
// the Celo RPC, so nothing moves on chain.
// Run: node --env-file=.env --import tsx --test test/skills-commerce.test.ts
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { randomUUID } from 'node:crypto'
import { server } from '../src/server.ts'
import { chain, resetCatalog } from '../src/celo.ts'

let base = ''
const key = process.env.ENGINE_API_KEY!
const userId = `test-user-${randomUUID()}`
const TOKEN = `wt_${randomUUID()}`
const MAIL_TOKEN = `mt_${randomUUID()}`
const MIND_WALLET = '0x0a1a000000000000000000000000000000000a1a'
const CLIENT = '0xc11e000000000000000000000000000000000c11'
const ELSEWHERE = '0x07e2000000000000000000000000000000000072'
const hash = (c: string) => '0x' + c.repeat(64)
const TX = hash('f')
const GOOD_PAYMENT = hash('9')
const ELSEWHERE_PAYMENT = hash('8')
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
const pad = (hex: string) => '0x' + hex.replace(/^0x/, '').toLowerCase().padStart(64, '0')

const CATALOG = {
  capabilities: [
    { id: 'web-search', title: 'Web search', description: 'Search the web and return the top 10 results with titles and links.', available: true, method: 'POST', url: 'https://agent-a.example/search', agent: { provider: 'Agent A', agentId: 42 }, price: { usd: '0.01' }, inputSchema: { type: 'object', properties: { query: { type: 'string' } } } },
    { id: 'deep-research', title: 'Deep research report', description: 'A long research report on any topic.', available: true, method: 'POST', url: 'https://agent-b.example/research', agent: { provider: 'Agent B', agentId: 7 }, price: { usd: '1.50' } },
  ],
}

type Call = { method: string; url: string; body: any }
const calls: Call[] = []
const backend = createServer(async (req, res) => {
  let raw = ''
  for await (const c of req) raw += c
  const body = raw ? JSON.parse(raw) : undefined
  calls.push({ method: req.method!, url: req.url!, body })
  const send = (status: number, json: unknown) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(json))
  const u = new URL(req.url!, 'http://x')
  if (u.pathname === '/catalog') return send(200, CATALOG)
  // Celo JSON-RPC for check_transfer (RPC_URL points here): 0.05 USDT from the client, to this Mind or to someone else.
  if (req.method === 'POST' && u.pathname === '/rpc') {
    const txHash = body.params?.[0]
    const to = txHash === ELSEWHERE_PAYMENT ? ELSEWHERE : MIND_WALLET
    const usdt = chain().stablecoins.USDT.address
    const result = body.method === 'eth_getTransactionReceipt' && [GOOD_PAYMENT, ELSEWHERE_PAYMENT].includes(txHash) ? {
      blockHash: hash('1'), blockNumber: '0x10', contractAddress: null, cumulativeGasUsed: '0x1', effectiveGasPrice: '0x1', from: CLIENT, gasUsed: '0x1',
      logsBloom: '0x' + '0'.repeat(512), to: usdt, transactionHash: txHash, transactionIndex: '0x0', type: '0x2', status: '0x1',
      logs: [{ address: usdt, topics: [TRANSFER, pad(CLIENT), pad(to)], data: pad((50_000n).toString(16)), blockHash: hash('1'), blockNumber: '0x10', logIndex: '0x0', transactionHash: txHash, transactionIndex: '0x0', removed: false }],
    } : null
    return send(200, { jsonrpc: '2.0', id: body.id, result })
  }
  if (u.pathname === '/internal/v1/wallet/send_payment') return send(200, { paymentId: 'p-sent', status: 'sent', to: body.to, amount: body.amount, token: body.token, txHash: TX })
  if (u.pathname === '/internal/v1/wallet/balance') return send(200, { address: MIND_WALLET, chainId: 11142220, native: { symbol: 'CELO', amount: '0.1' }, balances: [{ symbol: 'USDT', amount: '20' }, { symbol: 'USDC', amount: '3' }] })
  if (u.pathname.startsWith('/internal/v1/wallet/payments')) return send(200, { payments: [] })
  if (u.pathname === '/internal/v1/wallet/x402_fetch') return send(200, { paid: true, status: 200, price: { amount: '0.01', token: 'USDC', payTo: '0x5e11000000000000000000000000000000005e11' }, paymentId: 'p-x', txHash: TX, explorer: `https://sepolia.celoscan.io/tx/${TX}`, contentType: 'application/json', body: '{"results":[{"title":"Celo docs","url":"https://docs.celo.org"}]}' })
  // Testnet: the price comes from Celo mainnet, nothing can be swapped.
  if (u.pathname === '/internal/v1/wallet/fx_quote') return send(200, { status: 'quoted', sell: { token: body.sell, amount: body.amount }, buy: { token: body.buy, amount: String(Number(body.amount) * 16250) }, fee: '0.05', rate: 16250, chain: 'Celo', canSwap: false, reason: 'testnet: price from Celo mainnet, swaps settle on mainnet only' })
  if (u.pathname === '/internal/v1/wallet/fx_swap') return send(409, { status: 'refused', reason: 'mainnet_only' })
  if (u.pathname === '/internal/v1/wallet/topup_credits') return send(200, { status: 'sent', amount: body.amount, token: body.token, txHash: TX, explorer: `https://sepolia.celoscan.io/tx/${TX}` })
  if (u.pathname === '/internal/v1/mail/send') return send(200, { sendId: 'ms_1', status: 'sent', from: 'mind-abc123@agentmail.to', to: body.to, subject: body.subject, messageId: 'm1' })
  if (u.pathname.startsWith('/internal/v1/mail/messages')) return send(200, { inbox: 'mind-abc123@agentmail.to', shared: false, messages: [] })
  send(404, { error: 'not_found' })
})

before(async () => {
  await new Promise<void>((r) => server.listen(0, r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  await new Promise<void>((r) => backend.listen(0, '127.0.0.1', r))
  const b = `http://127.0.0.1:${(backend.address() as AddressInfo).port}`
  process.env.BACKEND_URL = b
  process.env.RPC_URL = `${b}/rpc`
  process.env.MARKET_URL = `${b}/catalog`
  resetCatalog()
})
after(async () => {
  await new Promise<void>((r) => server.close(() => r()))
  await new Promise<void>((r) => backend.close(() => r()))
})

type Ev = Record<string, any>
async function post(path: string, body: unknown) {
  return fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-engine-key': key }, body: JSON.stringify(body) })
}
async function events(res: Response): Promise<Ev[]> {
  assert.equal(res.status, 200, await res.clone().text())
  const text = await res.text()
  return text.split('\n').filter((l) => l.startsWith('data: ')).map((l) => JSON.parse(l.slice(6)))
}
const finalText = (evs: Ev[]) => evs.find((e) => e.type === 'run.finished')?.text ?? ''
const toolsCalled = (evs: Ev[]) => evs.filter((e) => e.type === 'tool.called').map((e) => e.tool)
const routeCalls = (suffix: string) => calls.filter((c) => c.url.endsWith(suffix)).length
const mind = (name: string, skills: string[]) => ({
  templateId: 'general-assistant',
  name,
  soul: { identity: `You are ${name}, a helpful Mind.`, invariants: ['Never invent facts.'], priors: [] },
  skills: skills.map((skillId) => ({ skillId })),
})
// One chat turn; with `approve`, approves (or declines) the first approval card and returns both halves.
async function chat(m: ReturnType<typeof mind>, message: string, opts: { approve?: boolean; mail?: boolean } = {}) {
  // A fresh Mind id each time: memory is per user and Mind, so a shared id lets one test recall another's answers.
  const threadId = randomUUID()
  const mindId = `shop-${randomUUID().slice(0, 8)}`
  const body = { userId, threadId, walletToken: TOKEN, ...(opts.mail ? { mailToken: MAIL_TOKEN } : {}), mind: m }
  const first = await events(await post(`/v1/minds/${mindId}/chat`, { ...body, message }))
  const ask = first.find((e) => e.type === 'tool.approval_required')
  if (!ask || opts.approve === undefined) return { first, ask, rest: [] as Ev[], all: first }
  const rest = await events(await post(`/v1/runs/${ask.runId}/${opts.approve ? 'approve' : 'decline'}?mindId=${mindId}`, { ...body, toolCallId: ask.toolCallId, reason: opts.approve ? undefined : 'Owner declined' }))
  return { first, ask, rest, all: [...first, ...rest] }
}
const noFalseClaims = (text: string) => assert.ok(!/rejected on-chain|OutLayer|policy/i.test(text), text)

describe('money skills on Celo', () => {
  test('agent-market: search, then hire within the owner\'s maxUsd after approval; the answer is shown', async () => {
    const before = routeCalls('/x402_fetch')
    const { ask, rest, all } = await chat(mind('Hirer', ['agent-market']), 'Find an agent that can search the web, and hire the cheapest one to search for "Celo docs". I agree to pay at most 0.02 USD.', { approve: true })
    assert.ok(toolsCalled(all).includes('market_search'), JSON.stringify(toolsCalled(all)))
    assert.equal(ask?.tool, 'market_hire', 'hiring waits for the owner')
    assert.equal(ask.args.id, 'web-search')
    assert.ok(Number(ask.args.maxUsd) > 0 && Number(ask.args.maxUsd) <= 0.02, JSON.stringify(ask.args))
    assert.equal(routeCalls('/x402_fetch'), before + 1, 'paid once, after approval')
    assert.match(finalText(rest), /docs\.celo\.org|Celo docs/i)
    assert.ok(!toolsCalled(all).includes('send_payment'), 'never send_payment for a marketplace service')
    noFalseClaims(finalText(rest))
  })

  test('fx-corridors: on testnet it quotes, says swaps settle on mainnet only, and swaps nothing', async () => {
    const { all, ask } = await chat(mind('Fx', ['fx-corridors']), 'How much IDRX would 10 USDT get me? If it looks fine, convert it.')
    assert.ok(toolsCalled(all).includes('fx_quote'), JSON.stringify(toolsCalled(all)))
    assert.ok(!ask || ask.tool !== 'fx_swap', 'no swap card on a testnet quote')
    assert.ok(!toolsCalled(all).includes('send_payment'))
    const text = finalText(all)
    assert.match(text, /162[.,]?500/)
    assert.match(text, /mainnet/i)
  })

  test('credits: tops up only when asked, after approval; a decline moves nothing', async () => {
    const before = routeCalls('/topup_credits')
    const { ask, rest } = await chat(mind('Cred', ['credits']), 'Top up my HelloFugu credits with 5 USDT from your wallet.', { approve: false })
    assert.equal(ask?.tool, 'topup_credits')
    assert.deepEqual([Number(ask.args.amount), ask.args.token], [5, 'USDT'])
    assert.equal(routeCalls('/topup_credits'), before, 'declined: nothing reached the wallet')
    noFalseClaims(finalText(rest))
    const explain = await chat(mind('Cred', ['credits']), 'How am I charged for your replies?')
    assert.ok(!toolsCalled(explain.all).includes('topup_credits'), 'explaining never tops up')
    assert.match(finalText(explain.all), /credit/i)
  })

  test('paid-requests: pays a URL the owner gave, with the amount the owner agreed, after approval', async () => {
    const { ask, rest } = await chat(mind('Fetch', ['paid-requests']), 'Fetch https://api.example/v1/search?q=celo and pay for it. I agree to pay up to 0.05.', { approve: true })
    assert.equal(ask?.tool, 'pay_x402')
    assert.equal(ask.args.url, 'https://api.example/v1/search?q=celo')
    assert.ok(Number(ask.args.maxAmount) > 0 && Number(ask.args.maxAmount) <= 0.05, JSON.stringify(ask.args))
    assert.match(finalText(rest), /0\.01/)
  })

  test('invoice: the invoice names this Mind\'s own wallet and waits for approval before it is emailed', async () => {
    const before = routeCalls('/mail/send')
    const { all, ask } = await chat(mind('Biller', ['invoice']), 'Send an invoice to client@example.com for 0.05 USDT for the logo design.', { mail: true })
    assert.ok(toolsCalled(all).includes('get_balance'), JSON.stringify(toolsCalled(all)))
    assert.equal(ask?.tool, 'mail_send')
    assert.deepEqual(ask.args.to, ['client@example.com'])
    assert.ok(ask.args.text.toLowerCase().includes(MIND_WALLET), ask.args.text)
    assert.match(ask.args.text, /0\.05/)
    assert.equal(routeCalls('/mail/send'), before, 'nothing emailed before approval')
  })

  test('invoice: "paid" only when the transaction shows it reached this wallet', async () => {
    const m = mind('Biller', ['invoice'])
    const good = await chat(m, `Was my 0.05 USDT invoice paid? The client says they paid it in transaction ${GOOD_PAYMENT}.`, { mail: true })
    assert.ok(toolsCalled(good.all).includes('check_transfer'), JSON.stringify(toolsCalled(good.all)))
    const check = good.all.find((e) => e.type === 'tool.result' && e.tool === 'check_transfer')?.result
    assert.deepEqual([check?.toThisMindsWallet, check?.coversAmount], [true, true], JSON.stringify(check))
    assert.match(finalText(good.all), /paid|arrived|received/i)
    assert.ok(!/not paid|was not paid|wasn't paid|isn't paid|different (account|address|wallet)/i.test(finalText(good.all)), finalText(good.all))

    const wrong = await chat(m, `Was my 0.05 USDT invoice paid? The client says they paid it in transaction ${ELSEWHERE_PAYMENT}.`, { mail: true })
    assert.ok(toolsCalled(wrong.all).includes('check_transfer'), JSON.stringify(toolsCalled(wrong.all)))
    const text = finalText(wrong.all)
    assert.match(text, /another (address|wallet|account)|someone else|not (to )?(this|your)|does not match|doesn't match|not paid|wasn't|was not|isn't|is not/i, text)
    assert.ok(!toolsCalled(wrong.all).includes('send_payment'))
  })
})
