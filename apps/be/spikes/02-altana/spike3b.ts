// Debug x402 against buy's gateway: sign the Celo Sepolia requirement by hand as v1 and v2 and send each.
import { readFileSync } from 'node:fs'
import { deserializeSession, signerFromPrivateKey, signX402Payment } from '@altananetwork/sdk'
const state = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const session = deserializeSession(JSON.parse(state.session3Serialized), signerFromPrivateKey(state.session3))
const url = process.env.URL ?? 'https://gateway.usebuy.ai/v1/social/x/posts/search'
const init = { method: 'POST', headers: { 'content-type': 'application/json' }, body: process.env.BODY ?? JSON.stringify({ query: 'celo' }) }
const first = await fetch(url, init)
const v1 = (await first.json()).accepts.find((a: any) => a.network === 'celo-sepolia')
const v2all = JSON.parse(Buffer.from(first.headers.get('payment-required')!, 'base64').toString('utf8'))
const v2 = v2all.accepts.find((a: any) => String(a.network).includes('11142220') || a.network === 'celo-sepolia')
console.log('v2 req', JSON.stringify(v2).slice(0, 300))
for (const [label, req, ver, header] of [['v1', v1, 1, 'X-PAYMENT']] as const) {
  if (!req) { console.log(label, 'no requirement'); continue }
  try {
    const signed = await signX402Payment(session, req as any, { x402Version: ver })
    console.log(label, 'payload', JSON.stringify(signed.payload).slice(0, 260))
    const res = await fetch(url, { ...init, headers: { ...init.headers, [header]: signed.header, ...(ver === 2 ? { 'X-PAYMENT': signed.header } : {}) } })
    const pr = res.headers.get('payment-required')
    console.log(label, 'status', res.status, 'error', pr ? JSON.parse(Buffer.from(pr, 'base64').toString('utf8')).error : (await res.clone().text()).slice(0, 200), 'receipt', res.headers.get('payment-response') ?? res.headers.get('x-payment-response'))
    if (res.ok) { console.log(label, 'BODY', (await res.text()).slice(0, 200)); break }
  } catch (e) { console.log(label, 'threw', (e as Error).message.slice(0, 200)) }
}
