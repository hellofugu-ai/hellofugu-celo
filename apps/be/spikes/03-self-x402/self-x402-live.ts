// Spike: Self Agent ID: Verified Agent Payments, live on Celo Sepolia. A HelloFugu Mind buys a Textile FX price from
// HelloFugu's own paid API (src/x402Sell.ts), as another agent would:
//   1. signs the request with its Self Agent ID key (selfHeaders, src/identity.ts), the seller checks it on chain with
//      Self's verifier (no stub);
//   2. gets the 402 price, signs the x402 v2 payment with its Altana session key (the same signX402 as x402_fetch);
//   3. the seller asks Celo's facilitator to /verify it, gets the live Textile price, then /settle.
// Without X402_API_KEY the run stops at /settle (503 x402_not_configured) after a valid /verify: nothing is paid.
// With it, 0.01 USDC moves from the Mind's wallet to X402_PAY_TO and the receipt carries the tx hash.
// Usage (local Postgres up, apps/be/.env): node --env-file=.env --import tsx spikes/03-self-x402/self-x402-live.ts <mindId>
//   X402_PAY_TO=0x… must be set (env or .env).
import type { AddressInfo } from 'node:net'

const mindId = process.argv[2]
if (!mindId) throw new Error('usage: self-x402-live.ts <mindId>')
if (!process.env.X402_PAY_TO) throw new Error('set X402_PAY_TO')
process.env.CHAIN ??= 'celo-sepolia'

const { server } = await import('../../src/server.ts')
const { pool } = await import('../../src/db.ts')
const { selfHeaders } = await import('../../src/identity.ts')
const { sessionOf } = await import('../../src/wallets.ts')
const { agentWallet } = await import('../../src/agentWallet.ts')
const { FX_QUOTE_PATH } = await import('../../src/x402Sell.ts')

await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}${FX_QUOTE_PATH}`
const body = JSON.stringify({ sell: 'USDT', buy: 'cNGN', amount: '1' })
const post = async (extra: Record<string, string>) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...(await selfHeaders(mindId, 'POST', url, body)), ...extra }, body })
const show = async (label: string, res: Response) => {
  const text = await res.text()
  console.log(`${label}: ${res.status} ${text.slice(0, 600)}`)
  return text
}

try {
  const unsigned = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body })
  await show('without a Self signature', unsigned)

  const self = await selfHeaders(mindId, 'POST', url, body)
  if (!self['x-self-agent-signature']) throw new Error('this Mind has no verified Self Agent ID with a stored key')
  console.log('Self agent address', self['x-self-agent-address'])

  const first = await post({})
  await show('signed, no payment', first)
  if (first.status !== 402) throw new Error('expected the 402 price')
  const challenge = JSON.parse(Buffer.from(first.headers.get('payment-required') ?? '', 'base64').toString('utf8'))
  const requirement = { ...challenge.accepts[0], resource: challenge.resource }

  const session = await sessionOf(mindId)
  const payment = await agentWallet().signX402(session, requirement, 2)
  const paid = await post({ 'payment-signature': payment, 'x-payment': payment })
  await show('signed and paid', paid)
  const receipt = paid.headers.get('payment-response')
  if (receipt) console.log('receipt', Buffer.from(receipt, 'base64').toString('utf8'))
} finally {
  await new Promise<void>((r) => server.close(() => r()))
  await pool.end()
}
