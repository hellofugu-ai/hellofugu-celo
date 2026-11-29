// Spike 02, part 2: the session pays its own relay fees in a stablecoin (feeToken), then the agent tops up the
// owner's credits from the wallet in one atomic intent (approve + Credits.deposit), tagged with ERC-8021.
// Usage: node --env-file=../../.env --import tsx spike2.ts <stateFile> <ownerAddress>
import { readFileSync, writeFileSync } from 'node:fs'
import { createClient, CELO_SEPOLIA, signerFromPrivateKey, parseAttribution } from '@altananetwork/sdk'
import { createPublicClient, encodeFunctionData, erc20Abi, http, parseAbi } from 'viem'
import { generatePrivateKey } from 'viem/accounts'
import { celoSepolia } from 'viem/chains'

const [stateFile, owner] = process.argv.slice(2) as [string, `0x${string}`]
const USDC = '0x01C5C0122039549AD1493B8220cABEdD739BC44E' as const
const USDT = '0xd077A400968890Eacc75cdc901F0356c943e4fDb' as const
const CREDITS = '0xf93eDd26E4F8065F3B1D99785b1DFcc82faa0810' as const
const state = JSON.parse(readFileSync(stateFile, 'utf8'))
state.session2 ??= generatePrivateKey()
writeFileSync(stateFile, JSON.stringify(state), { mode: 0o600 })
const rpc = createPublicClient({ chain: celoSepolia, transport: http() })
const client = createClient({ chains: [CELO_SEPOLIA], appCode: ['hellofugu', process.env.ATTRIBUTION_TAG!] })
const admin = signerFromPrivateKey(state.admin)
const wallet = await client.createWallet({ signer: admin })
console.log('wallet', wallet.address, 'USDC', await rpc.readContract({ address: USDC, abi: erc20Abi, functionName: 'balanceOf', args: [wallet.address] }))
const session = await client.grantSession({
  wallet, signer: admin, sessionSigner: signerFromPrivateKey(state.session2), feeToken: USDC, register: false,
  permissions: { calls: [{ to: USDC }, { to: USDT }, { to: CREDITS }], spend: [{ token: USDC, limit: 3_000_000n, period: 'day' }] },
  expiry: Math.floor(Date.now() / 1000) + 7 * 86400,
} as any)
console.log('granted', session.status, session.transactionHash)
const out = await client.execute({ session, feeToken: USDC, calls: [
  { to: USDC, data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [CREDITS, 1_000_000n] }), value: 0n },
  { to: CREDITS, data: encodeFunctionData({ abi: parseAbi(['function deposit(address,uint256,address) returns (uint256)']), functionName: 'deposit', args: [USDC, 1_000_000n, owner] }), value: 0n },
] } as any)
console.log('topup', out.status, out.statusCode, out.transactionHash)
if (out.transactionHash) {
  const tx = await rpc.getTransaction({ hash: out.transactionHash })
  console.log('attribution', JSON.stringify(parseAttribution(tx.input)))
}
// Over the cap: 5 USDC with a 3 USDC daily cap must be refused on chain.
const over = await client.execute({ session, feeToken: USDC, calls: [{ to: USDC, data: encodeFunctionData({ abi: erc20Abi, functionName: 'transfer', args: [owner, 5_000_000n] }), value: 0n }] } as any).catch((e: Error) => ({ status: 'THREW', message: e.message.split('\n')[0].slice(0, 200) }))
console.log('over cap', JSON.stringify(over, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)).slice(0, 300))
