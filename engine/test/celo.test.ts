// src/celo.ts pure parts and catalog/RPC reads against local fakes. No real network, LLM or database.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { chain, fromUnits, resetCatalog, resetChain, splitAmount, toUnits } from '../src/celo.ts'
import { toolRegistry } from '../src/tools.ts'
import { WALLET_KEY, walletContext } from '../src/wallet.ts'

const listen = async (s: Server) => { await new Promise<void>((r) => s.listen(0, '127.0.0.1', r)); return `http://127.0.0.1:${(s.address() as AddressInfo).port}` }
const close = (s: Server) => new Promise<void>((r) => s.close(() => r()))
const ctx = (token?: string) => ({ requestContext: { get: (k: string) => (k === WALLET_KEY ? walletContext(token) : undefined) } })
const run = (tool: keyof typeof toolRegistry, input: unknown, token?: string) => toolRegistry[tool].execute!(input as any, ctx(token) as any) as Promise<any>

test('toUnits and fromUnits convert decimals exactly, with no float on the way', () => {
  assert.equal(toUnits('1.5', 6), 1_500_000n)
  assert.equal(toUnits('0.000001', 6), 1n)
  assert.equal(toUnits('12', 6), 12_000_000n)
  assert.equal(toUnits('0.1234567', 6), 123_456n, 'digits past the decimals are cut, never rounded up')
  assert.equal(toUnits('1', 18), 10n ** 18n)
  assert.equal(fromUnits(1_500_000n, 6), '1.5')
  assert.equal(fromUnits(1n, 6), '0.000001')
  assert.equal(fromUnits(12_000_000n, 6), '12')
  assert.equal(fromUnits(0n, 6), '0')
  for (const a of ['0.01', '999999999.999999', '3.33']) assert.equal(fromUnits(toUnits(a, 6), 6), a)
})

test('splitAmount pays whole cents, never more than the total, and says what is left over', () => {
  const s = splitAmount('100', [{ to: 'a', weight: 1 }, { to: 'b', weight: 1 }, { to: 'c', weight: 1 }])
  assert.deepEqual(s.shares.map((x) => x.amount), ['33.33', '33.33', '33.33'])
  assert.deepEqual([s.amount, s.totalOfShares, s.leftOver], ['100', '99.99', '0.01'])
  const p = splitAmount('12.5', [{ to: 'a', weight: 40 }, { to: 'b', weight: 60 }])
  assert.deepEqual(p.shares.map((x) => x.amount), ['5', '7.5'])
  assert.equal(p.leftOver, '0')
  // Fractional weights work too (0.25 / 0.75).
  assert.deepEqual(splitAmount('1', [{ to: 'a', weight: 0.25 }, { to: 'b', weight: 0.75 }]).shares.map((x) => x.amount), ['0.25', '0.75'])
  assert.throws(() => splitAmount('1', [{ to: 'a', weight: 0 }, { to: 'b', weight: 0 }]), /more than 0/)
})

test('chain() reads chains/chains.json; CHAIN picks the entry and an unknown one fails fast', () => {
  const old = process.env.CHAIN
  try {
    delete process.env.CHAIN
    resetChain()
    assert.deepEqual([chain().key, chain().chainId, chain().explorer], ['celo-sepolia', 11142220, 'https://sepolia.celoscan.io'])
    assert.deepEqual(Object.keys(chain().stablecoins).sort(), ['USDC', 'USDT'])
    process.env.CHAIN = 'nope'
    resetChain()
    assert.throws(() => chain(), /CHAIN=nope is not in chains\/chains.json/)
  } finally {
    if (old === undefined) delete process.env.CHAIN
    else process.env.CHAIN = old
    resetChain()
  }
})

// ---------------------------------------------------------------- marketplace

const CATALOG = {
  capabilities: [
    { id: 'web-search', title: 'Web search', description: 'Search the web and return the top results.', available: true, method: 'POST', url: 'https://agent-a.example/search', platform: 'exa', agent: { provider: 'Agent A', agentId: 42, agentRegistry: 'eip155:42220:0x8004' }, priceOptions: [{ usd: '0.02' }, { usd: '0.01' }], inputSchema: { query: 'string' } },
    { id: 'deep-research', title: 'Deep research report', description: 'A long research report on any topic, with web search.', available: true, method: 'POST', url: 'https://agent-b.example/research', price: { usd: '1.50' } },
    { id: 'browser', title: 'Headless browser', description: 'Open a page in a browser and return its text.', available: true, method: 'GET', url: 'https://agent-c.example/browse' },
    { id: 'offline-search', title: 'Old search', description: 'Search that is switched off.', available: false, method: 'POST', url: 'https://agent-d.example/search', price: { usd: '0.001' } },
    { id: 'plain-http-search', title: 'Insecure search', description: 'Search over plain http.', available: true, method: 'POST', url: 'http://agent-e.example/search', price: { usd: '0.001' } },
  ],
}
const MIND = '0x0a1a000000000000000000000000000000000a1a'
let market: Server
let catalogHits = 0
const backendCalls: any[] = []
let backend: Server
before(async () => {
  market = createServer((req, res) => { catalogHits++; res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(CATALOG)) })
  process.env.MARKET_URL = `${await listen(market)}/v1/catalog`
  backend = createServer(async (req, res) => {
    let body = ''
    for await (const c of req) body += c
    backendCalls.push({ url: req.url, body: JSON.parse(body || '{}') })
    if (req.url === '/internal/v1/wallet/balance') return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ address: MIND, chainId: 11142220, native: { symbol: 'CELO', amount: '0' }, balances: [] }))
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ paid: true, status: 200, price: { amount: '0.01', token: 'USDC', payTo: null }, body: 'results' }))
  })
  process.env.BACKEND_URL = await listen(backend)
  process.env.ENGINE_API_KEY ??= 'engine-key-for-tests'
  resetCatalog()
})
after(async () => {
  delete process.env.MARKET_URL
  await close(market)
  await close(backend)
})

test('market_search ranks matching services, drops unavailable and non-https ones, and gives the lowest USD price', async () => {
  const out = await run('market_search', { query: 'web search' })
  assert.deepEqual(out.agents.map((a: any) => a.id), ['web-search', 'deep-research'], 'both words beat one; switched-off and http services never show')
  assert.equal(out.count, 2)
  const first = out.agents[0]
  assert.deepEqual([first.priceUsd, first.provider, first.erc8004AgentId, first.registry], [0.01, 'Agent A', 42, 'eip155:42220:0x8004'])
  assert.deepEqual(first.input, { query: 'string' })
  assert.equal(out.agents[1].priceUsd, 1.5)
  assert.equal(out.sandbox, true, 'Celo Sepolia marks the catalog as a sandbox')
  const browser = await run('market_search', { query: 'browser' })
  assert.deepEqual(browser.agents.map((a: any) => [a.id, a.priceUsd, a.erc8004AgentId]), [['browser', null, null]])
  assert.deepEqual((await run('market_search', { query: 'zzz nothing' })).agents, [])
  assert.equal((await run('market_search', { query: 'search', limit: 1 })).agents.length, 1)
  assert.equal(catalogHits, 1, 'the catalog is read once and cached')
})

test('market_hire pays only a listed service, through the backend with the owner\'s maxUsd, and never sends secrets', async () => {
  const before = backendCalls.length
  const missing = await run('market_hire', { id: 'offline-search', input: { query: 'x' }, maxUsd: '1' }, 'wt_test.abc')
  assert.deepEqual([missing.paid, missing.status], [false, 404], 'a switched-off service is not hireable')
  const secret = await run('market_hire', { id: 'web-search', input: { query: '{{secrets.KEY}}' }, maxUsd: '1' }, 'wt_test.abc')
  assert.deepEqual([secret.paid, secret.status], [false, 400])
  assert.equal(backendCalls.length, before, 'neither reached the backend')
  const ok = await run('market_hire', { id: 'web-search', input: { query: 'celo' }, maxUsd: '0.02' }, 'wt_test.abc')
  assert.deepEqual([ok.id, ok.paid, ok.body], ['web-search', true, 'results'])
  assert.deepEqual(backendCalls.at(-1), { url: '/internal/v1/wallet/x402_fetch', body: { url: 'https://agent-a.example/search', method: 'POST', body: '{"query":"celo"}', maxAmount: '0.02' } })
  await run('market_hire', { id: 'browser', input: { url: 'https://example.com' }, maxUsd: '0.5' }, 'wt_test.abc')
  assert.deepEqual(backendCalls.at(-1).body, { url: 'https://agent-c.example/browse', method: 'GET', maxAmount: '0.5' }, 'a GET service gets no body')
  await assert.rejects(run('market_hire', { id: 'web-search', input: {}, maxUsd: '1' }), /no wallet yet/)
})

// ---------------------------------------------------------------- check_address against a fake JSON-RPC

test('check_address says contract or wallet, with native and stablecoin balances, from the chain', async () => {
  const CONTRACT = '0xc0de00000000000000000000000000000000c0de'
  const rpc = createServer(async (req, res) => {
    let raw = ''
    for await (const c of req) raw += c
    const one = (m: any) => {
      const [a] = m.params ?? []
      if (m.method === 'eth_getCode') return a.toLowerCase() === CONTRACT ? '0x6080' : '0x'
      if (m.method === 'eth_getBalance') return '0x' + (2n * 10n ** 18n).toString(16)
      if (m.method === 'eth_call') return '0x' + (1_250_000n).toString(16).padStart(64, '0')
      if (m.method === 'eth_chainId') return '0xaa044c'
      return null
    }
    const msg = JSON.parse(raw)
    const out = Array.isArray(msg) ? msg.map((m) => ({ jsonrpc: '2.0', id: m.id, result: one(m) })) : { jsonrpc: '2.0', id: msg.id, result: one(msg) }
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(out))
  })
  const old = process.env.RPC_URL
  process.env.RPC_URL = await listen(rpc)
  try {
    const c = await run('check_address', { address: CONTRACT })
    assert.equal(c.isContract, true)
    assert.equal(c.address.toLowerCase(), CONTRACT)
    assert.notEqual(c.address, CONTRACT, 'returned with its checksum')
    assert.equal(c.native, '2 CELO')
    assert.deepEqual(c.balances, [{ symbol: 'USDT', amount: '1.25' }, { symbol: 'USDC', amount: '1.25' }])
    assert.match(c.explorer, /^https:\/\/sepolia\.celoscan\.io\/address\/0x/)
    const w = await run('check_address', { address: '0xa11ce00000000000000000000000000000000a11' })
    assert.equal(w.isContract, false)
  } finally {
    if (old === undefined) delete process.env.RPC_URL
    else process.env.RPC_URL = old
    await close(rpc)
  }
})

// ---------------------------------------------------------------- check_transfer against a fake receipt

test('check_transfer decodes stablecoin transfers and compares receiver and amount itself', async () => {
  const USDT = chain().stablecoins.USDT.address
  const USDC = chain().stablecoins.USDC.address
  const CLIENT = '0xc11e000000000000000000000000000000000c11'
  const OTHER = '0x07e2000000000000000000000000000000000072'
  const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
  const pad = (hex: string) => '0x' + hex.replace(/^0x/, '').toLowerCase().padStart(64, '0')
  const hash = (c: string) => '0x' + c.repeat(64)
  const log = (token: string, to: string, units: bigint, i: number) => ({ address: token, topics: [TRANSFER, pad(CLIENT), pad(to)], data: pad(units.toString(16)), blockHash: hash('1'), blockNumber: '0x10', logIndex: `0x${i}`, transactionHash: hash('9'), transactionIndex: '0x0', removed: false })
  // 9…: 3 USDT to this Mind in two transfers plus 1 USDC; 8…: 5 USDT to someone else; 7…: reverted; anything else: not found.
  const receipts: Record<string, unknown> = {
    [hash('9')]: { logs: [log(USDT, MIND, 2_000_000n, 0), log(USDT, MIND, 1_000_000n, 1), log(USDC, MIND, 1_000_000n, 2)], status: '0x1' },
    [hash('8')]: { logs: [log(USDT, OTHER, 5_000_000n, 0)], status: '0x1' },
    [hash('7')]: { logs: [], status: '0x0' },
  }
  const rpc = createServer(async (req, res) => {
    let raw = ''
    for await (const c of req) raw += c
    const msg = JSON.parse(raw)
    const r = receipts[msg.params?.[0]] as any
    const result = msg.method === 'eth_getTransactionReceipt' && r ? {
      blockHash: hash('1'), blockNumber: '0x10', contractAddress: null, cumulativeGasUsed: '0x1', effectiveGasPrice: '0x1', from: CLIENT, gasUsed: '0x1',
      logsBloom: '0x' + '0'.repeat(512), to: USDT, transactionHash: msg.params[0], transactionIndex: '0x0', type: '0x2', ...r,
    } : null
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }))
  })
  const old = process.env.RPC_URL
  process.env.RPC_URL = await listen(rpc)
  try {
    const ok = await run('check_transfer', { txHash: hash('9'), amount: '3', token: 'USDT' }, 'wt_test.abc')
    assert.deepEqual([ok.status, ok.toThisMindsWallet, ok.coversAmount], ['succeeded', true, true])
    assert.deepEqual(ok.transfers.map((t: any) => [t.token, t.amount]), [['USDT', '2'], ['USDT', '1'], ['USDC', '1']])
    assert.equal(ok.explorer, `https://sepolia.celoscan.io/tx/${hash('9')}`)
    assert.equal((await run('check_transfer', { txHash: hash('9'), amount: '3.01', token: 'USDT' }, 'wt_test.abc')).coversAmount, false, 'one cent short')
    assert.equal((await run('check_transfer', { txHash: hash('9'), amount: '2', token: 'USDC' }, 'wt_test.abc')).coversAmount, false, 'only USDC counts for a USDC invoice')
    const elsewhere = await run('check_transfer', { txHash: hash('8'), amount: '1', token: 'USDT' }, 'wt_test.abc')
    assert.deepEqual([elsewhere.toThisMindsWallet, elsewhere.coversAmount], [false, false], 'paid to someone else')
    const reverted = await run('check_transfer', { txHash: hash('7'), amount: '1', token: 'USDT' }, 'wt_test.abc')
    assert.deepEqual([reverted.status, reverted.coversAmount], ['failed', false])
    const missing = await run('check_transfer', { txHash: hash('6'), amount: '1', token: 'USDT' }, 'wt_test.abc')
    assert.deepEqual([missing.status, missing.coversAmount], ['not_found', false])
    // Without a wallet it still reads the chain, but cannot say whose wallet received it.
    const noWallet = await run('check_transfer', { txHash: hash('8'), amount: '1', token: 'USDT' })
    assert.deepEqual([noWallet.toThisMindsWallet, noWallet.coversAmount], [undefined, true])
  } finally {
    if (old === undefined) delete process.env.RPC_URL
    else process.env.RPC_URL = old
    await close(rpc)
  }
})
