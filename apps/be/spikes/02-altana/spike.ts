// Spike 02: Altana smart agentic wallet on Celo Sepolia, end to end.
// 1. create a wallet (admin key held here; in the app the admin is the owner's passkey)
// 2. fund it with CELO for the KeyStore registration and relay fees
// 3. grant a session key: USD₮ spend cap, contract allowlist, expiry
// 4. the session (the agent) sends an allowed, attribution-tagged call
// 5. the session tries a call outside its allowlist: must fail
// Usage: node --env-file=../../.env --import tsx spike.ts <stateFile> ; FUNDER_KEY from sc/.env
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { createClient, CELO_SEPOLIA, signerFromPrivateKey, serializeSession, parseAttribution } from '@altananetwork/sdk'
import { createPublicClient, createWalletClient, encodeFunctionData, erc20Abi, http, parseEther, formatEther } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { celoSepolia } from 'viem/chains'

const stateFile = process.argv[2]
const USDT = '0xd077A400968890Eacc75cdc901F0356c943e4fDb' as const
const CREDITS = '0xf93eDd26E4F8065F3B1D99785b1DFcc82faa0810' as const
const REGISTRY = '0x56979C925faA2b84637f2991c31fD6B1b33624b0' as const
const TAG = process.env.ATTRIBUTION_TAG!

const state: { admin: `0x${string}`; session: `0x${string}` } = existsSync(stateFile)
  ? JSON.parse(readFileSync(stateFile, 'utf8'))
  : { admin: generatePrivateKey(), session: generatePrivateKey() }
writeFileSync(stateFile, JSON.stringify(state), { mode: 0o600 })

const rpc = createPublicClient({ chain: celoSepolia, transport: http() })
const client = createClient({ chains: [CELO_SEPOLIA], appCode: ['hellofugu', TAG] })
const admin = signerFromPrivateKey(state.admin)
const wallet = await client.createWallet({ signer: admin })
const address = wallet.address
console.log('wallet', address)

const bal = await rpc.getBalance({ address })
console.log('CELO balance', formatEther(bal))
if (bal < parseEther(process.env.MIN_CELO ?? '0.5')) {
  const funder = createWalletClient({ chain: celoSepolia, transport: http(), account: privateKeyToAccount(process.env.FUNDER_KEY as `0x${string}`) })
  const hash = await funder.sendTransaction({ to: address, value: parseEther(process.env.TOPUP_CELO ?? '0.6') })
  await rpc.waitForTransactionReceipt({ hash })
  console.log('funded 0.6 CELO', hash)
}

const quote = await client.quoteGrantSession({
  wallet, signer: admin,
  permissions: { calls: [{ to: USDT }, { to: CREDITS }], spend: [{ token: USDT, limit: 5_000_000n, period: 'day' }] },
  expiry: Math.floor(Date.now() / 1000) + 7 * 86400,
  register: process.env.REGISTER !== 'false',
} as any)
const q = quote as any
console.log('grant quote lines', JSON.stringify(q.lines?.map((l: any) => ({ needed: String(l.needed), value: String(l.value), feeToken: l.feeToken })), null, 0), 'balances', JSON.stringify(q.balances ?? q.balance ?? null, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)))

const session = await client.grantSession({
  wallet, signer: admin,
  sessionSigner: signerFromPrivateKey(state.session),
  permissions: { calls: [{ to: USDT }, { to: CREDITS }], spend: [{ token: USDT, limit: 5_000_000n, period: 'day' }] },
  expiry: Math.floor(Date.now() / 1000) + 7 * 86400,
  register: process.env.REGISTER !== 'false',
} as any)
console.log('granted', session.status, session.transactionHash, 'agentIdentity', JSON.stringify((session as any).agentIdentity ?? null, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)))
console.log('serialized', JSON.stringify(serializeSession(session)).slice(0, 300))

const ok = await client.execute({ session, calls: [{ to: USDT, data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [CREDITS, 1_000_000n] }), value: 0n }] })
console.log('allowed call', ok.status, ok.statusCode, ok.transactionHash)
if (ok.transactionHash) {
  const tx = await rpc.getTransaction({ hash: ok.transactionHash })
  console.log('attribution in tx', JSON.stringify(parseAttribution(tx.input)))
  console.log('allowance now', await rpc.readContract({ address: USDT, abi: erc20Abi, functionName: 'allowance', args: [address, CREDITS] }))
}

const bad = await client.execute({ session, calls: [{ to: REGISTRY, data: '0x54fd4d50', value: 0n }] }).catch((e: Error) => ({ status: 'THREW', statusCode: 0, transactionHash: undefined, message: e.message.slice(0, 200) }))
console.log('disallowed call', JSON.stringify(bad, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)).slice(0, 400))
