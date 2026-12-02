// What a Mind can do with its owner's Altana wallet beyond plain payments, as internal routes for the engine's tools
// (same three checks as /internal/v1/wallet/*: loopback, engine key, wallet token):
//   x402_fetch     pay for one HTTP request (x402) from the wallet: any x402 seller, e.g. services on buy (usebuy.ai)
//   fx_quote       a Textile FX quote between USD₮ and a local stablecoin (live mainnet price, no signature)
//   fx_swap        that conversion, settled from the wallet in one atomic intent (approve + swap), Celo mainnet only
//   topup_credits  top up the owner's pay-as-you-go credits from the wallet (approve + Credits.deposit)
//   bridge_quote   a LI.FI route to another chain; bridge_send sends it (approve + LI.FI call), where the chain has it
// The session's on-chain allowlist and spend caps bound all of them; the engine asks the owner first (approval).
import type { IncomingMessage } from 'node:http'
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { encodeFunctionData, erc20Abi, getAddress, toHex, type Address, type Hex } from 'viem'
import { z } from 'zod'
import { agentWallet } from './agentWallet.ts'
import { abi, chain, explorerTx, loadChain, stablecoin } from './chain.ts'
import { newId } from './crypto.ts'
import { query } from './db.ts'
import { HttpError, UPSTREAM_ERROR, readBody } from './http.ts'
import { selfHeaders } from './identity.ts'
import { tokenOf } from './payments.ts'
import { fromUnits, sessionOf, toUnits } from './wallets.ts'

type Ctx = { userId: string; mindId: string }
type Out = { status: number; body: unknown } | null

// ---------------------------------------------------------------- x402

/** Only public https hosts: the backend never pays for (or reaches) something on its own network. */
export async function assertPublicHttps(raw: string): Promise<URL> {
  let u: URL
  try { u = new URL(raw) } catch { throw new HttpError(400, 'invalid_url') }
  if (u.protocol !== 'https:' || u.username || u.password) throw new HttpError(400, 'https_only')
  const host = u.hostname.replace(/^\[|\]$/g, '')
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => [])
  if (!addrs.length) throw new HttpError(400, 'unresolvable_host')
  const privateIp = (a: string) => /^(10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(a) || /^(::1|fc|fd|fe80)/i.test(a)
  if (addrs.some((a) => privateIp(a.address))) throw new HttpError(400, 'private_host')
  return u
}

const x402Schema = z.object({
  url: z.string().url().max(2000),
  method: z.enum(['GET', 'POST']).default('GET'),
  body: z.string().max(20_000).optional(),
  // The most the owner agreed to pay for this one request, in the token's decimal units (e.g. "0.05").
  maxAmount: z.string().regex(/^\d{1,6}(\.\d{1,18})?$/),
})

type Requirement = { scheme?: string; network?: string; asset?: string; payTo?: string; maxAmountRequired?: string; amount?: string; description?: string }

type Challenge = { version: 1 | 2; accepts: Requirement[]; resource?: unknown }

/**
 * Reads a 402 challenge. A v1 body (`x402Version: 1`, `accepts`) is preferred when the seller offers one: Altana's
 * v2 envelope was refused by buy's gateway while v1 settled. Otherwise the v2 PAYMENT-REQUIRED header.
 */
async function challengeOf(res: Response): Promise<Challenge> {
  const body = await res.json().catch(() => null) as { x402Version?: number; accepts?: Requirement[] } | null
  if (body?.accepts?.length && (body.x402Version ?? 1) === 1) return { version: 1, accepts: body.accepts }
  const header = res.headers.get('payment-required')
  if (header) {
    try {
      const v2 = JSON.parse(Buffer.from(header, 'base64').toString('utf8')) as { accepts?: Requirement[]; resource?: unknown }
      return { version: 2, accepts: v2.accepts ?? [], resource: v2.resource }
    } catch { /* nothing usable */ }
  }
  return { version: 2, accepts: body?.accepts ?? [] }
}

const onThisChain = (r: Requirement) => {
  const n = String(r.network ?? '').toLowerCase()
  return n === `eip155:${chain.chainId}` || n === chain.key || n === chain.name.toLowerCase().replace(/\s+/g, '-')
}

async function x402Fetch(ctx: Ctx, req: IncomingMessage): Promise<Out> {
  const body = await readBody(req, x402Schema)
  const url = await assertPublicHttps(body.url)
  const init: RequestInit = { method: body.method, ...(body.body ? { body: body.body, headers: { 'content-type': 'application/json' } } : {}), redirect: 'manual' }
  // With a Self Agent ID the Mind signs each request as a human-backed agent (sellers that require one check it; the
  // others ignore the headers). A new signature per request: a seller accepts each one once.
  const signed = async () => ({ ...(init.headers as Record<string, string> | undefined), ...(await selfHeaders(ctx.mindId, body.method, url.toString(), body.body)) })
  // First without paying: a free answer costs nothing, and a 402 tells us the price before anything is signed.
  const first = await fetch(url, { ...init, headers: await signed(), signal: AbortSignal.timeout(20_000) }).catch(() => { throw new HttpError(UPSTREAM_ERROR, 'seller_unreachable') })
  if (first.status !== 402) return { status: 200, body: { paid: false, status: first.status, contentType: first.headers.get('content-type'), body: (await first.text()).slice(0, 20_000) } }
  const challenge = await challengeOf(first)
  const reqs = challenge.accepts.filter(onThisChain)
  const known = reqs.map((r) => ({ r, t: r.asset ? stablecoin(r.asset) : undefined })).filter((x) => x.t)
  if (!known.length) return { status: 200, body: { paid: false, status: 402, reason: 'no_payment_option_on_this_chain', accepts: reqs.slice(0, 5) } }
  const cheapest = known.map((x) => ({ ...x, units: BigInt(x.r.maxAmountRequired ?? x.r.amount ?? '0') })).sort((a, b) => (a.units < b.units ? -1 : 1))[0]
  const max = toUnits(body.maxAmount, cheapest.t!.decimals)
  const price = { amount: fromUnits(cheapest.units, cheapest.t!.decimals), token: cheapest.t!.symbol, payTo: cheapest.r.payTo ?? null }
  if (cheapest.units > max) return { status: 200, body: { paid: false, status: 402, reason: 'over_max_amount', price } }

  const session = await sessionOf(ctx.mindId)
  const id = newId('pay')
  await query('insert into agent_payments (id, mind_id, to_account, token, amount_units, chain_id, status, message) values ($1, $2, $3, $4, $5, $6, $7, $8)',
    [id, ctx.mindId, (cheapest.r.payTo ?? '').toLowerCase(), cheapest.t!.symbol, cheapest.units.toString(), chain.chainId, 'pending', `x402: ${url.host}${url.pathname}`.slice(0, 500)])
  let paid: Response
  try {
    const requirement = challenge.version === 2 ? { ...cheapest.r, resource: challenge.resource } : cheapest.r
    const header = await agentWallet().signX402(session, requirement, challenge.version)
    const headers = { ...(await signed()), 'X-PAYMENT': header, ...(challenge.version === 2 ? { 'PAYMENT-SIGNATURE': header } : {}) }
    paid = await fetch(url, { ...init, headers, signal: AbortSignal.timeout(150_000) })
  } catch (e) {
    const message = (e as Error).message.split('\n')[0].slice(0, 300)
    await query(`update agent_payments set status = 'failed', message = $2, updated_at = now() where id = $1`, [id, message])
    return { status: 200, body: { paid: false, status: 402, reason: 'payment_failed', message, price, paymentId: id } }
  }
  const receipt = paid.headers.get('payment-response') ?? paid.headers.get('x-payment-response')
  let txHash: string | undefined
  try { txHash = receipt ? JSON.parse(Buffer.from(receipt, 'base64').toString('utf8')).transaction : undefined } catch { /* no receipt */ }
  const ok = paid.status >= 200 && paid.status < 300
  await query('update agent_payments set status = $2, tx_hash = $3, updated_at = now() where id = $1', [id, ok ? 'sent' : 'failed', txHash ?? null])
  return { status: 200, body: { paid: ok, status: paid.status, price, paymentId: id, ...(txHash ? { txHash, explorer: explorerTx(txHash) } : {}), contentType: paid.headers.get('content-type'), body: (await paid.text()).slice(0, 20_000) } }
}

// ---------------------------------------------------------------- Textile FX

const MAINNET_TEXTILE = { apiUrl: 'https://api.textilecredit.com/v2', chainId: 42220 }
export const fxSchema = z.object({
  sell: z.string().min(2).max(10),
  buy: z.string().min(2).max(10),
  amount: z.string().regex(/^\d{1,12}(\.\d{1,18})?$/),
})

// Corridor tokens are mainnet tokens: on a testnet the quote is read from mainnet (a price, nothing moves).
function fxToken(symbol: string) {
  const all = chain.textile ? chain.stablecoinList : mainnetTokens()
  const t = all.find((x) => x.symbol.toLowerCase() === symbol.toLowerCase())
  if (!t) throw new HttpError(400, 'unknown_token', { accepted: all.map((x) => x.symbol) })
  return t
}
let mainnetCache: typeof chain.stablecoinList | undefined
function mainnetTokens() {
  if (mainnetCache) return mainnetCache
  // chains.json is the one source of token addresses; the Celo mainnet entry has the corridor tokens.
  mainnetCache = loadChain('celo').stablecoinList
  return mainnetCache
}

async function textile(path: string, body: unknown, headers: Record<string, string> = {}) {
  const base = chain.textile?.apiUrl ?? MAINNET_TEXTILE.apiUrl
  const res = await fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(75_000) })
    .catch(() => { throw new HttpError(UPSTREAM_ERROR, 'textile_unreachable') })
  const json = await res.json().catch(() => ({})) as { data?: any; error?: any; details?: any }
  return { status: res.status, json }
}

async function fxQuote(req: IncomingMessage): Promise<Out> {
  return { status: 200, body: await quoteFx(await readBody(req, fxSchema)) }
}

/**
 * A Textile FX price for one conversion. Also sold to other agents over x402 (`src/x402Sell.ts`). Textile's
 * `/rfq/preview` puts the amounts straight in `data` (`status: "preview"`, read live 2 Dec 2026); older answers nested
 * them in `data.quote`, which this read alone, so every live quote came back `no_quote`.
 */
export async function quoteFx(b: z.infer<typeof fxSchema>) {
  const sell = fxToken(b.sell)
  const buy = fxToken(b.buy)
  const chainId = chain.textile ? chain.chainId : MAINNET_TEXTILE.chainId
  const { status, json } = await textile('/rfq/preview', { chainId, sellToken: sell.address, buyToken: buy.address, sellAmount: toUnits(b.amount, sell.decimals).toString() })
  if (status !== 200) return { status: 'no_quote' as const, reason: String(json.error?.code ?? json.error ?? `textile answered ${status}`) }
  const d = json.data ?? {}
  const q = d.quote ?? (d.buyAmount ? d : null)
  if (d.status === 'no_quote' || !q?.buyAmount) return { status: 'no_quote' as const, reason: String(d.reason ?? 'no_quote') }
  return {
    status: 'quoted' as const,
    sell: { token: sell.symbol, amount: fromUnits(BigInt(q.sellAmount ?? toUnits(b.amount, sell.decimals)), sell.decimals) },
    buy: { token: buy.symbol, amount: fromUnits(BigInt(q.buyAmount), buy.decimals) },
    fee: q.feeAmount ? fromUnits(BigInt(q.feeAmount), sell.decimals) : null,
    rate: Number(fromUnits(BigInt(q.buyAmount), buy.decimals)) / Number(b.amount),
    ...(d.availableSellAmount ? { available: { token: sell.symbol, amount: fromUnits(BigInt(d.availableSellAmount), sell.decimals) } } : {}),
    source: 'Textile FX',
    chain: chain.textile ? chain.name : 'Celo mainnet (price only: this network has no Textile FX)',
    canSwap: !!chain.textile,
  }
}

async function fxSwap(ctx: Ctx, req: IncomingMessage): Promise<Out> {
  if (!chain.textile) throw new HttpError(409, 'fx_not_on_this_chain', { note: 'Textile FX settles on Celo mainnet only' })
  const b = await readBody(req, fxSchema)
  const sell = fxToken(b.sell)
  const buy = fxToken(b.buy)
  const session = await sessionOf(ctx.mindId)
  const taker = session.address
  const request = { chainId: chain.chainId, sellToken: sell.address, buyToken: buy.address, sellAmount: toUnits(b.amount, sell.decimals).toString(), taker }
  let { status, json } = await textile('/rfq/request', request)
  if (status === 401 && json.details?.reason === 'proof_of_control_required') {
    // Wallet-only access: the session key signs Textile's TakerControl for the Altana account (ERC-1271).
    const nonce = toHex(crypto.getRandomValues(new Uint8Array(32)))
    const issuedAt = Date.now()
    const { createClient, networkByChainId, deserializeSession, signerFromPrivateKey } = await import('@altananetwork/sdk')
    const client = createClient({ chains: [networkByChainId(chain.chainId)!] })
    const signature = await client.signOrderTypedData({
      session: deserializeSession(session.serialized, signerFromPrivateKey(session.privateKey)),
      typedData: {
        domain: { name: 'Textile Taker Control', version: '1', chainId: chain.chainId },
        types: { TakerControl: [{ name: 'taker', type: 'address' }, { name: 'chainId', type: 'uint256' }, { name: 'nonce', type: 'bytes32' }, { name: 'issuedAt', type: 'uint256' }] },
        primaryType: 'TakerControl',
        message: { taker, chainId: BigInt(chain.chainId), nonce, issuedAt: BigInt(issuedAt) },
      } as never,
    })
    ;({ status, json } = await textile('/rfq/request', { ...request, takerProof: { nonce, issuedAt, signature } }))
  }
  const d = json.data ?? {}
  if (status !== 200 || d.status !== 'quoted') return { status: 200, body: { status: 'no_quote', reason: d.reason ?? json.error?.code ?? `textile answered ${status}` } }
  if (Date.now() >= Date.parse(d.quote.expiresAt)) return { status: 200, body: { status: 'no_quote', reason: 'quote_expired' } }
  const calls = [d.transactions.approval, d.transactions.swap].filter(Boolean).map((t: { to: Address; data: Hex; value: string }) => ({ to: getAddress(t.to), data: t.data, value: BigInt(t.value ?? '0') }))
  const out = await agentWallet().execute(session, calls)
  if (out.status !== 'sent') return { status: 200, body: { status: out.status, message: out.message } }
  await textile(`/rfq/${d.rfqId}/submit`, { txHash: out.txHash }, d.claimToken ? { 'X-Rfq-Claim': d.claimToken } : {}).catch(() => null)
  return { status: 200, body: { status: 'swapped', sell: { token: sell.symbol, amount: fromUnits(d.quote.sellAmount, sell.decimals) }, buy: { token: buy.symbol, amount: fromUnits(d.quote.buyAmount, buy.decimals) }, txHash: out.txHash, explorer: explorerTx(out.txHash) } }
}

// ---------------------------------------------------------------- bridge (LI.FI)

// Destination chains by name, for the model's words. LI.FI takes numeric chain ids.
const DEST_CHAINS: Record<string, number> = { ethereum: 1, base: 8453, arbitrum: 42161, optimism: 10, polygon: 137, bnb: 56, bsc: 56, avalanche: 43114, celo: 42220, gnosis: 100, linea: 59144, scroll: 534352 }
const bridgeSchema = z.object({
  token: z.string().min(2).max(10).default('USDT'),
  amount: z.string().regex(/^\d{1,9}(\.\d{1,6})?$/),
  toChain: z.string().min(2).max(20),
  toToken: z.string().min(2).max(10).optional(),
  recipient: z.string().regex(/^0x[0-9a-fA-F]{40}$/).optional(),
})

async function lifiQuote(b: z.infer<typeof bridgeSchema>, fromAddress: Address) {
  const bridge = chain.bridge
  if (!bridge) throw new HttpError(409, 'bridge_not_on_this_chain')
  const fromChain = bridge.contract ? chain.chainId : 42220
  const from = (bridge.contract ? chain.stablecoinList : mainnetTokens()).find((t) => t.symbol.toLowerCase() === b.token.toLowerCase())
  if (!from) throw new HttpError(400, 'unknown_token')
  const toChain = DEST_CHAINS[b.toChain.trim().toLowerCase()] ?? Number(b.toChain)
  if (!Number.isInteger(toChain) || toChain <= 0) throw new HttpError(400, 'unknown_chain', { known: Object.keys(DEST_CHAINS) })
  const q = new URLSearchParams({ fromChain: String(fromChain), toChain: String(toChain), fromToken: from.address, toToken: b.toToken ?? (b.token.toUpperCase() === 'USDT' ? 'USDT' : 'USDC'), fromAmount: toUnits(b.amount, from.decimals).toString(), fromAddress, toAddress: b.recipient ?? fromAddress, integrator: 'hellofugu' })
  const res = await fetch(`${bridge.apiUrl}/quote?${q}`, { signal: AbortSignal.timeout(30_000) }).catch(() => { throw new HttpError(UPSTREAM_ERROR, 'bridge_unreachable') })
  const d = await res.json().catch(() => ({})) as any
  if (!res.ok || !d.estimate) return { ok: false as const, reason: String(d.message ?? `LI.FI answered ${res.status}`).slice(0, 200) }
  const toDecimals = Number(d.action?.toToken?.decimals ?? 6)
  return {
    ok: true as const, from, fromChain, toChain, d,
    summary: {
      from: { chain: fromChain === 42220 ? 'Celo' : chain.name, token: from.symbol, amount: b.amount },
      to: { chainId: toChain, token: String(d.action?.toToken?.symbol ?? b.toToken ?? ''), amount: fromUnits(d.estimate.toAmount, toDecimals), minAmount: fromUnits(d.estimate.toAmountMin, toDecimals), recipient: b.recipient ?? fromAddress },
      via: String(d.toolDetails?.name ?? d.tool ?? 'LI.FI'),
      seconds: Number(d.estimate.executionDuration ?? 0),
      feesUsd: [...(d.estimate.feeCosts ?? []), ...(d.estimate.gasCosts ?? [])].reduce((a: number, f: { amountUSD?: string }) => a + Number(f.amountUSD ?? 0), 0).toFixed(4),
    },
  }
}

async function bridgeQuote(ctx: Ctx, req: IncomingMessage): Promise<Out> {
  const b = await readBody(req, bridgeSchema)
  const { address } = await sessionOf(ctx.mindId)
  const q = await lifiQuote(b, address)
  if (!q.ok) return { status: 200, body: { status: 'no_quote', reason: q.reason } }
  return { status: 200, body: { status: 'quoted', ...q.summary, canSend: !!chain.bridge?.contract, ...(chain.bridge?.contract ? {} : { note: `Price from Celo mainnet: ${chain.name} has no bridge, so nothing can be sent from here.` }) } }
}

async function bridgeSend(ctx: Ctx, req: IncomingMessage): Promise<Out> {
  if (!chain.bridge?.contract) throw new HttpError(409, 'bridge_not_on_this_chain')
  const b = await readBody(req, bridgeSchema)
  const session = await sessionOf(ctx.mindId)
  const q = await lifiQuote(b, session.address)
  if (!q.ok) return { status: 200, body: { status: 'no_quote', reason: q.reason } }
  const tx = q.d.transactionRequest as { to: Address; data: Hex; value?: string }
  // Only LI.FI's own contract, which the owner put on the session's allowlist; anything else is refused here first.
  if (tx.to.toLowerCase() !== chain.bridge.contract.toLowerCase()) return { status: 200, body: { status: 'not_allowed', message: 'the bridge route uses a contract this wallet does not allow' } }
  const units = toUnits(b.amount, q.from.decimals)
  const out = await agentWallet().execute(session, [
    { to: q.from.address, data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [tx.to, units] }) },
    { to: tx.to, data: tx.data, value: BigInt(tx.value ?? '0') },
  ])
  if (out.status !== 'sent') return { status: 200, body: { status: out.status, message: out.message } }
  return { status: 200, body: { status: 'sent', ...q.summary, txHash: out.txHash, explorer: explorerTx(out.txHash), track: `https://scan.li.fi/tx/${out.txHash}` } }
}

// ---------------------------------------------------------------- credits top-up from the Mind's wallet

const topupSchema = z.object({ amount: z.string().regex(/^\d{1,6}(\.\d{1,6})?$/), token: z.string().default('USDT') })

async function topupCredits(ctx: Ctx, req: IncomingMessage): Promise<Out> {
  if (!chain.contracts) throw new HttpError(503, 'credits_not_deployed')
  const b = await readBody(req, topupSchema)
  const t = tokenOf(b.token)
  if (!chain.contracts.creditTokens.some((a) => a.toLowerCase() === t.address.toLowerCase())) throw new HttpError(400, 'token_not_accepted_for_credits')
  const units = toUnits(b.amount, t.decimals)
  const [owner] = await query<{ wallet_address: string }>('select wallet_address from users where id = $1', [ctx.userId])
  if (!owner?.wallet_address.startsWith('0x')) throw new HttpError(403, 'demo_not_allowed')
  const session = await sessionOf(ctx.mindId)
  const credits = chain.contracts.credits
  const out = await agentWallet().execute(session, [
    { to: t.address, data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [credits, units] }) },
    { to: credits, data: encodeFunctionData({ abi: abi.credits, functionName: 'deposit', args: [t.address, units, getAddress(owner.wallet_address)] }) },
  ])
  if (out.status !== 'sent') return { status: 200, body: { status: out.status, message: out.message } }
  return { status: 200, body: { status: 'topped_up', amount: fromUnits(units, t.decimals), token: t.symbol, account: getAddress(owner.wallet_address), txHash: out.txHash, explorer: explorerTx(out.txHash) } }
}

export async function agentToolRoute(name: string, req: IncomingMessage, ctx: Ctx): Promise<Out> {
  if (req.method !== 'POST') return null
  if (name === 'x402_fetch') return x402Fetch(ctx, req)
  if (name === 'fx_quote') return fxQuote(req)
  if (name === 'fx_swap') return fxSwap(ctx, req)
  if (name === 'topup_credits') return topupCredits(ctx, req)
  if (name === 'bridge_quote') return bridgeQuote(ctx, req)
  if (name === 'bridge_send') return bridgeSend(ctx, req)
  return null
}
