// Spike 02, part 3: the agent pays an x402 seller (buy's marketplace on Celo, sandbox offer on Celo Sepolia) from
// the Altana wallet with a session granted with x402Tokens (approvals made in the grant) and a USDC fee token.
// Usage: node --env-file=../../.env --import tsx spike3.ts <stateFile>
import { readFileSync, writeFileSync } from 'node:fs'
import { createClient, CELO_SEPOLIA, signerFromPrivateKey } from '@altananetwork/sdk'
import { createPublicClient, erc20Abi, http } from 'viem'
import { generatePrivateKey } from 'viem/accounts'
import { celoSepolia } from 'viem/chains'

const stateFile = process.argv[2]
const USDC = '0x01C5C0122039549AD1493B8220cABEdD739BC44E' as const
const state = JSON.parse(readFileSync(stateFile, 'utf8'))
state.session3 ??= generatePrivateKey()
writeFileSync(stateFile, JSON.stringify(state), { mode: 0o600 })
const rpc = createPublicClient({ chain: celoSepolia, transport: http() })
const client = createClient({ chains: [CELO_SEPOLIA], appCode: ['hellofugu', process.env.ATTRIBUTION_TAG!] })
const admin = signerFromPrivateKey(state.admin)
const wallet = await client.createWallet({ signer: admin })
const bal = () => rpc.readContract({ address: USDC, abi: erc20Abi, functionName: 'balanceOf', args: [wallet.address] })
console.log('wallet', wallet.address, 'USDC before', await bal())
const reuse = process.env.REUSE === '1'
const session = reuse ? (await import('@altananetwork/sdk')).deserializeSession(JSON.parse(state.session3Serialized), signerFromPrivateKey(state.session3)) : await client.grantSession({
  wallet, signer: admin, sessionSigner: signerFromPrivateKey(state.session3), feeToken: USDC, register: false, x402Tokens: [USDC],
  permissions: { calls: [{ to: USDC }], spend: [{ token: USDC, limit: 1_000_000n, period: 'day' }] },
  expiry: Math.floor(Date.now() / 1000) + 3 * 86400,
} as any)
if (!reuse) { state.session3Serialized = JSON.stringify((await import('@altananetwork/sdk')).serializeSession(session as any)); writeFileSync(stateFile, JSON.stringify(state), { mode: 0o600 }) }
console.log('granted', (session as any).status ?? 'reused', (session as any).transactionHash ?? '')
const url = 'https://gateway.usebuy.ai/v1/social/x/posts/search'
const first = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: 'celo' }) })
console.log('unpaid status', first.status)
const res = await client.fetchWithX402({ session, url, chainId: 11142220, preferRail: (process.env.RAIL as any) ?? 'eip3009', init: { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: 'celo' }) } } as any)
const receipt = res.headers.get('payment-response') ?? res.headers.get('x-payment-response')
let settled: unknown = null
try { settled = receipt ? JSON.parse(Buffer.from(receipt, 'base64').toString('utf8')) : null } catch { settled = receipt }
const body = await res.text()
const pr = res.headers.get('payment-required')
let prErr: unknown = null
try { prErr = pr ? JSON.parse(Buffer.from(pr, 'base64').toString('utf8')).error : null } catch { prErr = 'undecodable' }
console.log('paid status', res.status, 'receipt', JSON.stringify(settled).slice(0, 300), 'error(header)', JSON.stringify(prErr), 'error(body)', JSON.stringify((() => { try { return JSON.parse(body).error } catch { return null } })()))
console.log('body', body.slice(0, 300).replace(/\s+/g, ' '))
await new Promise((r) => setTimeout(r, 4000))
console.log('USDC after', await bal())
