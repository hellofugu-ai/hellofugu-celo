// Self Agent ID: Verified Agent Payments. HelloFugu sells one API to other agents over x402: a live Textile FX price
// (`POST /v1/x402/fx-quote`, body `{ sell, buy, amount }`), paid per request in USDC to X402_PAY_TO through Celo's
// x402 facilitator. Only an agent with a Self Agent ID (a real, unique human behind it, proven with a passport and
// zero knowledge) is served: the request must carry Self's agent signature headers, checked on chain before any price
// is offered or any payment is taken. HelloFugu's own Minds sign their x402 requests the same way
// (`selfHeaders` in src/identity.ts, used by x402_fetch in src/agentTools.ts).
//
// Order, so nobody pays for nothing: Self check -> body -> 402 with the price (no payment yet) -> facilitator /verify ->
// the Textile price -> facilitator /settle -> 200 with the price and the PAYMENT-RESPONSE receipt.
// x402 v2 (the PAYMENT-REQUIRED / PAYMENT-SIGNATURE headers): Celo's mainnet facilitator only speaks v2 (GET /supported,
// read 2 Dec 2026). Only /settle needs X402_API_KEY.
import type { IncomingMessage, ServerResponse } from 'node:http'
import { HEADERS, SelfAgentVerifier } from '@selfxyz/agent-sdk'
import { quoteFx, fxSchema } from './agentTools.ts'
import { chain } from './chain.ts'
import { config } from './config.ts'
import { HttpError, UPSTREAM_ERROR, sendJson } from './http.ts'
import { toUnits } from './wallets.ts'

export const FX_QUOTE_PATH = '/v1/x402/fx-quote'
const MAX_BODY = 4096

export type SelfCheck = { valid: boolean; agentId?: bigint; agentAddress?: string; error?: string }
type SelfInput = { signature: string; timestamp: string; method: string; url: string; body?: string; keytype?: string; agentKey?: string }

let verifier: { verify(p: SelfInput): Promise<SelfCheck> } | undefined
// One verifier per process: it caches on-chain status for a minute and keeps the replay cache (a signature is
// accepted once). sybilLimit(0): one person may run several Minds (Self allows up to 10 agents per human).
function selfVerifier() {
  if (!chain.self) throw new HttpError(503, 'self_not_on_this_chain')
  verifier ??= SelfAgentVerifier.create().network(chain.self.network).sybilLimit(0).rateLimit({ perMinute: 30 }).build()
  return verifier
}
let checkSelf = (p: SelfInput): Promise<SelfCheck> => selfVerifier().verify(p)
let quote = quoteFx
/** Tests only: replace the on-chain Self check and the Textile price. */
export function setSellDeps(d: { checkSelf?: typeof checkSelf; quote?: typeof quoteFx }) {
  if (d.checkSelf) checkSelf = d.checkSelf
  if (d.quote) quote = d.quote
}

async function rawBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const c of req) {
    size += (c as Buffer).length
    if (size > MAX_BODY) throw new HttpError(413, 'body_too_large')
    chunks.push(c as Buffer)
  }
  return Buffer.concat(chunks).toString('utf8')
}

const header = (req: IncomingMessage, name: string) => {
  const v = req.headers[name]
  return typeof v === 'string' ? v : undefined
}
const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64')

/** What this API costs, as an x402 v2 requirement: USDC on this chain, to X402_PAY_TO. */
function requirement() {
  const usdc = chain.stablecoinList.find((t) => t.symbol === 'USDC' && t.x402)
  if (!usdc || !chain.x402) throw new HttpError(503, 'x402_not_on_this_chain')
  return {
    scheme: 'exact',
    network: chain.x402.network,
    amount: toUnits(config.x402FxQuotePrice, usdc.decimals).toString(),
    asset: usdc.address,
    payTo: config.x402PayTo,
    maxTimeoutSeconds: 120,
    extra: { name: usdc.x402!.name, version: usdc.x402!.version },
  }
}

async function facilitator(path: '/verify' | '/settle', body: unknown) {
  const headers: Record<string, string> = { 'content-type': 'application/json' }
  if (path === '/settle') headers['x-api-key'] = config.x402ApiKey
  const res = await fetch(`${config.x402FacilitatorUrl || chain.x402!.facilitatorUrl}${path}`, { method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(60_000) })
    .catch(() => { throw new HttpError(UPSTREAM_ERROR, 'facilitator_unreachable') })
  const json = await res.json().catch(() => ({})) as Record<string, unknown>
  return { status: res.status, json }
}

export async function sellFxQuote(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (!config.x402PayTo) throw new HttpError(503, 'x402_not_configured')
  const raw = await rawBody(req)

  // 1. Self Agent ID: the request is signed by an agent key registered in Self's registry with a human proof.
  const signature = header(req, HEADERS.SIGNATURE)
  const timestamp = header(req, HEADERS.TIMESTAMP)
  if (!signature || !timestamp) {
    return sendJson(res, 401, { error: 'self_agent_required', note: 'Sign the request with a Self Agent ID (x-self-agent-signature, x-self-agent-timestamp): https://docs.self.xyz/docs/agent-id' })
  }
  const self = await checkSelf({ signature, timestamp, method: req.method ?? 'POST', url: req.url ?? FX_QUOTE_PATH, body: raw, keytype: header(req, HEADERS.KEYTYPE), agentKey: header(req, HEADERS.KEY) })
  if (!self.valid) return sendJson(res, 401, { error: 'self_agent_not_verified', reason: self.error ?? 'not verified' })

  // 2. What is asked.
  let parsed: unknown
  try { parsed = JSON.parse(raw || '{}') } catch { throw new HttpError(400, 'invalid_json') }
  const ask = fxSchema.safeParse(parsed)
  if (!ask.success) throw new HttpError(400, 'invalid_body', { issues: ask.error.issues })

  // 3. No payment yet: the price.
  const accepts = [requirement()]
  const resource = { url: FX_QUOTE_PATH, description: 'Live Textile FX price between USD₮ and a local stablecoin on Celo, for Self-verified agents', mimeType: 'application/json' }
  const paymentHeader = header(req, 'payment-signature') ?? header(req, 'x-payment')
  if (!paymentHeader) {
    const challenge = { x402Version: 2, error: 'payment_required', resource, accepts }
    res.setHeader('payment-required', b64(challenge))
    return sendJson(res, 402, challenge)
  }

  // 4. The payment: checked by the facilitator first; settled only once the price is in hand.
  let payload: Record<string, unknown>
  try { payload = JSON.parse(Buffer.from(paymentHeader, 'base64').toString('utf8')) } catch { throw new HttpError(400, 'invalid_payment_header') }
  const deal = { x402Version: 2, paymentPayload: payload, paymentRequirements: accepts[0] }
  const checked = await facilitator('/verify', deal)
  if (checked.status !== 200 || checked.json.isValid !== true) {
    return sendJson(res, 402, { error: 'payment_invalid', reason: String(checked.json.invalidReason ?? checked.json.error ?? `facilitator answered ${checked.status}`), accepts })
  }
  const answer = await quote(ask.data)
  if (answer.status !== 'quoted') return sendJson(res, 502, { error: 'no_quote', reason: answer.reason, note: 'Nothing was charged.' })
  if (!config.x402ApiKey) throw new HttpError(503, 'x402_not_configured')
  const settled = await facilitator('/settle', deal)
  if (settled.status !== 200 || settled.json.success !== true) {
    return sendJson(res, 402, { error: 'payment_failed', reason: String(settled.json.errorReason ?? settled.json.error ?? `facilitator answered ${settled.status}`) })
  }
  const receipt = { success: true, transaction: settled.json.transaction, network: settled.json.network ?? chain.x402!.network, payer: settled.json.payer }
  console.log('x402 sale', JSON.stringify({ path: FX_QUOTE_PATH, selfAgentId: String(self.agentId ?? ''), payer: receipt.payer, tx: receipt.transaction }))
  res.setHeader('payment-response', b64(receipt))
  return sendJson(res, 200, { ...answer, selfAgentId: String(self.agentId ?? ''), payment: receipt })
}
