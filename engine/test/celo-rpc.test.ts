// check_address and check_transfer against the real Celo Sepolia RPC (needs internet, no database or LLM).
// Integration only (`bun run test`): never load test a public RPC.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chain } from '../src/celo.ts'
import { toolRegistry } from '../src/tools.ts'

const run = (tool: keyof typeof toolRegistry, input: unknown) => toolRegistry[tool].execute!(input as any, {} as any) as Promise<any>

test('the USDT token on Celo Sepolia is a contract; an unused address is a plain wallet', async () => {
  const usdt = chain().stablecoins.USDT.address
  const token = await run('check_address', { address: usdt })
  assert.equal(token.isContract, true)
  assert.equal(token.chain, 'Celo Sepolia')
  const unused = await run('check_address', { address: '0x000000000000000000000000000000000000dEaD' })
  assert.equal(unused.isContract, false)
  assert.match(unused.native, / CELO$/)
})

test('a transaction hash that does not exist is not_found, never covered', async () => {
  const out = await run('check_transfer', { txHash: '0x' + '0'.repeat(63) + '1', amount: '1', token: 'USDT' })
  assert.deepEqual([out.status, out.coversAmount, out.transfers], ['not_found', false, []])
})

test('invalid addresses never reach the RPC', async () => {
  const parsed = await toolRegistry.check_address.inputSchema!['~standard'].validate({ address: 'alice.testnet' })
  assert.ok('issues' in parsed && parsed.issues?.length)
})
