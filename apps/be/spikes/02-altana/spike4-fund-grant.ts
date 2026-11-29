// Spike 04: the web app's "Connect a wallet" funding and grant, live on Celo Sepolia, without a browser.
// Same steps and the same price logic as apps/fe ConnectWalletDialog: quote the grant (relay fee in a dollar
// stablecoin, KeyStore registration on), work out what the wallet is missing per token (grantNeeds), send exactly that
// from the funder as the app's "Send from your wallet" does (ERC-20 transfer with the attribution suffix, CELO through
// its token interface), quote again until nothing is missing, then grant and check the session key is on chain.
// The admin here is a private key (the app's is the owner's passkey); the fees and registrations are the same.
// Usage: node --env-file=../../.env --import tsx spikes/02-altana/spike4-fund-grant.ts <stateFile>   (FUNDER_KEY in env)
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { accountHasKey, CELO_SEPOLIA, createClient, keyHashForSessionOrKey, signerFromPrivateKey } from '@altananetwork/sdk'
import { createPublicClient, createWalletClient, erc20Abi, formatUnits, http, type Address, type Hex } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { celoSepolia } from 'viem/chains'
import { grantNeeds, padded, quoteComplete, shortfalls, ZERO_ADDRESS } from '../../../fe/src/modules/wallet/data/grantNeeds.ts'

const stateFile = process.argv[2]
const CHAIN = 11142220
const CELO_TOKEN = '0x471EcE3750Da237f93B8E339c536989b8978a438' as Address
const USDT = '0xd077A400968890Eacc75cdc901F0356c943e4fDb' as Address
const USDC = '0x01C5C0122039549AD1493B8220cABEdD739BC44E' as Address
const CREDITS = '0xf93eDd26E4F8065F3B1D99785b1DFcc82faa0810' as Address
const SUFFIX = process.env.ATTRIBUTION_DATA_SUFFIX as Hex
const TAG = process.env.ATTRIBUTION_TAG!
const decimalsOf: Record<string, number> = { [ZERO_ADDRESS]: 18, [USDT.toLowerCase()]: 6, [USDC.toLowerCase()]: 6 }
const name = (t: string) => (t === ZERO_ADDRESS ? 'CELO' : t === USDC.toLowerCase() ? 'USDC' : t === USDT.toLowerCase() ? 'USDT' : t)

const state: { admin: Hex; session: Hex } = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : { admin: generatePrivateKey(), session: generatePrivateKey() }
writeFileSync(stateFile, JSON.stringify(state), { mode: 0o600 })

const rpc = createPublicClient({ chain: celoSepolia, transport: http() })
const funder = createWalletClient({ chain: celoSepolia, transport: http(), account: privateKeyToAccount(process.env.FUNDER_KEY as Hex) })
const client = createClient({ chains: [CELO_SEPOLIA], appCode: ['hellofugu', TAG] })
const admin = signerFromPrivateKey(state.admin)
const wallet = await client.createWallet({ signer: admin })
console.log('wallet', wallet.address)

const permissions = { calls: [{ to: USDC }, { to: CREDITS }], spend: [{ token: USDC, limit: 10_000_000n, period: 'day' as const }] }
const expiry = Math.floor(Date.now() / 1000) + 30 * 86400
const common = { wallet, signer: admin, feeToken: [USDT, USDC], permissions, expiry, register: true }

async function held(): Promise<Map<string, bigint>> {
  const [celo, usdt, usdc] = await Promise.all([
    rpc.getBalance({ address: wallet.address }),
    rpc.readContract({ address: USDT, abi: erc20Abi, functionName: 'balanceOf', args: [wallet.address] }),
    rpc.readContract({ address: USDC, abi: erc20Abi, functionName: 'balanceOf', args: [wallet.address] }),
  ])
  return new Map([[ZERO_ADDRESS, celo], [USDT.toLowerCase(), usdt], [USDC.toLowerCase(), usdc]])
}

/** "Send from your wallet": an ERC-20 transfer with the suffix; CELO through its token. */
async function send(token: string, amount: bigint) {
  const address = token === ZERO_ADDRESS ? CELO_TOKEN : (token as Address)
  const hash = await funder.writeContract({ address, abi: erc20Abi, functionName: 'transfer', args: [wallet.address, amount], dataSuffix: SUFFIX })
  const r = await rpc.waitForTransactionReceipt({ hash })
  console.log('sent', formatUnits(amount, decimalsOf[token] ?? 18), name(token), r.status, hash)
}

// Without a fee token the quote is incomplete (seen 29 Nov: it named only the root registration's 0.189 CELO, no relay
// fee and no session registration), so a little stablecoin goes first, as the app now asks.
{
  const h = await held()
  if ((h.get(USDT.toLowerCase()) ?? 0n) + (h.get(USDC.toLowerCase()) ?? 0n) === 0n) await send(USDC.toLowerCase(), 500_000n)
}
for (let round = 1; round <= 4; round++) {
  let quote: unknown
  try {
    quote = await client.quoteGrantSession(common as never)
  } catch (e) {
    const m = (e as Error).message
    // No fee token held at all: the app asks for a little stablecoin first (0.5).
    if (/relay fee/i.test(m)) { console.log('quote: no fee token yet'); await send(USDC.toLowerCase(), 500_000n); continue }
    throw e
  }
  const needs = grantNeeds(quote, CHAIN)
  const have = await held()
  const missing = shortfalls(needs, have)
  console.log(`round ${round} needs`, [...needs].map(([t, a]) => `${formatUnits(a, decimalsOf[t] ?? 18)} ${name(t)}`).join(', '),
    '| held', [...have].map(([t, a]) => `${formatUnits(a, decimalsOf[t] ?? 18)} ${name(t)}`).join(', '), '| complete', quoteComplete(quote))
  if (missing.size === 0 && quoteComplete(quote)) break
  if (missing.size === 0) throw new Error(`quote incomplete with nothing missing: ${JSON.stringify(quote, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))}`)
  for (const [t, a] of missing) await send(t, padded(a, decimalsOf[t] ?? 18))
}

const sessionSigner = signerFromPrivateKey(state.session)
const granted = await client.grantSession({ ...common, sessionSigner } as never) as { status?: string; transactionHash?: string; publicKey?: Hex }
console.log('granted', granted.status, granted.transactionHash)
const onChain = await accountHasKey(rpc as never, wallet.address, keyHashForSessionOrKey((granted.publicKey ?? sessionSigner.publicKey) as Hex))
console.log('session key on chain:', onChain)
const after = await held()
console.log('left in the wallet', [...after].map(([t, a]) => `${formatUnits(a, decimalsOf[t] ?? 18)} ${name(t)}`).join(', '))
