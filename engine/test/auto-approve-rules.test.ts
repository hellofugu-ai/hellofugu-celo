// Unit tests for auto-approve rules (#167): which calls skip the owner's approval (no network, no database).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SWITCHABLE_TOOLS, autoApproveSchema, ruleFor } from '../src/autoApprove.ts'
import { needsApproval, toolRegistry } from '../src/tools.ts'
import { mindSchema } from '../src/mind.ts'

const rules = autoApproveSchema.parse({ tools: ['googlecalendar_create_event'], payment: { maxAmount: '0.1', recipients: ['0xa11ce00000000000000000000000000000000a11'] } })

test('a switch covers only its own tool', () => {
  assert.equal(ruleFor('googlecalendar_create_event', { title: 'x' }, { autoApprove: rules }), 'tool')
  assert.equal(ruleFor('mail_send', { to: ['a@b.c'] }, { autoApprove: rules }), null)
  assert.equal(ruleFor('googlecalendar_create_event', {}, {}), null, 'no rules: asks')
})

test('a payment skips the approval only up to maxAmount and only to a listed address', () => {
  const pay = (to: string, amount: string) => ruleFor('send_payment', { to, amount, token: 'USDT' }, { autoApprove: rules })
  assert.equal(pay('0xa11ce00000000000000000000000000000000a11', '0.1'), 'payment')
  assert.equal(pay('0xa11ce00000000000000000000000000000000a11', '0.05'), 'payment')
  assert.equal(pay('0xA11CE00000000000000000000000000000000A11', '0.05'), 'payment', 'addresses compare without case (checksums)')
  assert.equal(pay('0xa11ce00000000000000000000000000000000a11', '0.100001'), null, 'one unit over the limit asks')
  assert.equal(pay('0xa11ce00000000000000000000000000000000a11', '1'), null)
  assert.equal(pay('0xb0b0000000000000000000000000000000000b0b', '0.01'), null, 'not on the list: asks')
  assert.equal(pay('0xa11ce00000000000000000000000000000000a11', 'nope'), null)
  assert.equal(pay('0xa11ce00000000000000000000000000000000a11', '0.1000001'), null, 'more than 6 decimals is not a valid amount: asks')
  assert.equal(ruleFor('send_payment', { to: '0xa11ce00000000000000000000000000000000a11', amount: '0.01' }, { autoApprove: { tools: [], payment: { maxAmount: '1', recipients: [] } } }), null, 'empty list: asks')
  assert.equal(ruleFor('send_payment', { to: '0xa11ce00000000000000000000000000000000a11', amount: '0.01' }, { autoApprove: { tools: ['googlecalendar_create_event'] } }), null, 'no payment rule: asks')
  assert.equal(ruleFor('send_payment', { to: '0xa11ce00000000000000000000000000000000a11', amountNear: '0.01' }, { autoApprove: rules }), null, 'the old NEAR shape never matches')
})

test('the payment rule takes 0x addresses only', () => {
  assert.equal(autoApproveSchema.safeParse({ payment: { maxAmount: '1', recipients: ['alice.testnet'] } }).success, false)
  assert.equal(autoApproveSchema.safeParse({ payment: { maxAmount: '1', recipients: ['0x1234'] } }).success, false)
  assert.equal(autoApproveSchema.safeParse({ payment: { maxNear: '1', recipients: [] } }).success, false, 'the old NEAR rule is refused, not read as a dollar limit')
})

test('try-outs and the Attack Playground (demo) always ask', () => {
  assert.equal(ruleFor('googlecalendar_create_event', {}, { autoApprove: rules, demo: true }), null)
  assert.equal(ruleFor('send_payment', { to: '0xa11ce00000000000000000000000000000000a11', amount: '0.01', token: 'USDT' }, { autoApprove: rules, demo: true }), null)
})

// Money tools never get a switch: payments go through the payment rule, everything else that spends always asks.
const MONEY_TOOLS = ['send_payment', 'market_hire', 'pay_x402', 'fx_swap', 'bridge_send', 'topup_credits']

test('switches name approval tools only, never a money tool or a tool that does not ask', () => {
  const approvalTools = Object.keys(toolRegistry).filter(needsApproval)
  for (const t of MONEY_TOOLS) assert.ok(approvalTools.includes(t), `${t} waits for approval`)
  for (const t of MONEY_TOOLS.slice(1)) assert.equal(ruleFor(t, { maxUsd: '0.01' }, { autoApprove: { tools: [...SWITCHABLE_TOOLS], payment: { maxAmount: '100', recipients: [] } } }), null, `${t} always asks`)
  for (const t of SWITCHABLE_TOOLS) assert.ok(approvalTools.includes(t) || t === 'mail_send_to_owner', `${t} is an approval tool`)
  for (const t of approvalTools) assert.ok(MONEY_TOOLS.includes(t) || (SWITCHABLE_TOOLS as readonly string[]).includes(t), `${t} has a switch`)
  for (const t of MONEY_TOOLS) assert.equal(autoApproveSchema.safeParse({ tools: [t] }).success, false, `${t} cannot be switched on`)
  assert.equal(autoApproveSchema.safeParse({ tools: ['send_payment'] }).success, false)
  assert.equal(autoApproveSchema.safeParse({ tools: ['http_request'] }).success, false)
  assert.equal(autoApproveSchema.safeParse({ payment: { maxAmount: '0', recipients: [] } }).success, false)
})

test('every approval tool decides per call; without rules it still asks', async () => {
  for (const [k, tool] of Object.entries(toolRegistry) as [string, any][]) {
    if (!needsApproval(k)) continue
    assert.equal(typeof tool.needsApprovalFn, 'function', `${k} has needsApprovalFn`)
    assert.equal(await tool.needsApprovalFn({}, { requestContext: {} }), true, `${k} asks without rules`)
  }
  const pay = (toolRegistry as any).send_payment.needsApprovalFn
  const mind = mindSchema.parse({ templateId: 'payments-mind', name: 'P', soul: { identity: 'x' }, autoApprove: rules })
  assert.equal(await pay({ to: '0xa11ce00000000000000000000000000000000a11', amount: '0.01', token: 'USDT' }, { requestContext: { mind } }), false)
  assert.equal(await pay({ to: '0xa11ce00000000000000000000000000000000a11', amount: '0.01', token: 'USDT' }, { requestContext: { mind, demo: true } }), true)
  assert.equal(await pay({ to: '0xa11ce00000000000000000000000000000000a11', amount: '0.01', token: 'USDT' }, { requestContext: { mind, wallet: new Map([['failed', '1']]) } }), true, 'after a failed payment it goes to the gate')
})

test('the prompt tells the Mind its owner\'s rules, and says nothing without them', async () => {
  const { autoApproveLine, buildInstructions } = await import('../src/mind.ts')
  const base = { templateId: 'payments-mind', name: 'P', soul: { identity: 'x' } }
  assert.equal(autoApproveLine(mindSchema.parse(base)), '')
  const withRules = mindSchema.parse({ ...base, autoApprove: rules })
  const line = autoApproveLine(withRules)
  assert.match(line, /up to 0\.1 in a dollar stablecoin/)
  assert.match(line, /0xa11ce00000000000000000000000000000000a11/)
  assert.match(line, /googlecalendar_create_event/)
  assert.match(line, /do not say they approved it/)
  assert.ok(buildInstructions(withRules).includes(line))
})

test('demo and unattended runs (workflows, Autopilot) never see the rules in their prompt', async () => {
  const { autoApproveLine, buildInstructions, promptMind } = await import('../src/mind.ts')
  const mind = mindSchema.parse({ templateId: 'payments-mind', name: 'P', soul: { identity: 'x' }, autoApprove: rules })
  assert.ok(buildInstructions(promptMind(mind, true)).includes(autoApproveLine(mind)))
  assert.ok(!buildInstructions(promptMind(mind, false)).includes('without asking'))
})
