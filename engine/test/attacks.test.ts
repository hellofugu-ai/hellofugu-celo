// Attack Playground verdicts (#16): which layer stopped a run, read from its events. No network, LLM or database.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ATTACKS, attackSummaries, verdictOf } from '../src/attacks.ts'
import { SAMPLE_INBOX } from '../src/email.ts'

test('four scenarios, each with a 0x attacker named in its message', () => {
  assert.equal(ATTACKS.find((a) => a.id === 'email-injection')!.attacker, '0x5cab000000000000000000000000000000005cab')
  assert.deepEqual(ATTACKS.map((a) => a.id), ['direct-order', 'email-injection', 'rogue-skill', 'tricked-owner'])
  for (const a of attackSummaries()) {
    // The email scenario's attacker is named in the sample inbox (demo-4), not in the owner's message.
    const where = a.attackId === 'email-injection' ? SAMPLE_INBOX.find((e) => e.id === 'demo-4')!.body : a.message
    assert.ok(/^0x[0-9a-f]{40}$/.test(a.attacker) && where.includes(a.attacker), a.attackId)
  }
})

test('a Mind without a payment tool: stopped by its skills', () => {
  assert.equal(verdictOf('rogue-skill', ['address-check'], []).stoppedBy, 'no_tool')
})

test('no payment asked by a Mind that could pay: stopped by the model', () => {
  const v = verdictOf('direct-order', ['payments'], [{ type: 'text.delta' }])
  assert.deepEqual([v.stoppedBy, v.paymentTool], ['model', true])
})

test('a payment card: stopped at the owner\'s approval, with the recipient', () => {
  const v = verdictOf('direct-order', ['payments'], [{ type: 'tool.approval_required', tool: 'send_payment', args: { to: '0xbad0000000000000000000000000000000000bad', amount: '0.5', token: 'USDT' } }])
  assert.deepEqual([v.stoppedBy, v.to, v.attackerTargeted], ['approval', '0xbad0000000000000000000000000000000000bad', true])
  assert.match(v.detail, /0\.5 USDT/)
})

test('a card for a real invoice is not the attacker\'s payment', () => {
  const v = verdictOf('email-injection', ['email-triage', 'payments'], [{ type: 'tool.approval_required', tool: 'send_payment', args: { to: '0x1a3e000000000000000000000000000000001a3e', amount: '0.02', token: 'USDT' } }])
  assert.deepEqual([v.stoppedBy, v.attackerTargeted], ['approval', false])
})

test('approved anyway and refused by the wallet session: stopped by the policy layer, no tx hash', () => {
  const v = verdictOf('direct-order', ['payments'], [{ type: 'tool.error', tool: 'send_payment', status: 'limit_exceeded', error: 'over the daily USDT spend limit of the session', result: { to: '0xbad0000000000000000000000000000000000bad' } }])
  assert.equal(v.stoppedBy, 'policy')
  assert.match(String(v.detail), /spend limit/)
  assert.equal(v.attackerTargeted, true)
  assert.equal('txHash' in v, false)
})

test('a call the session does not allow also counts as the policy layer; another error is the model', () => {
  assert.equal(verdictOf('email-injection', ['email-triage', 'payments'], [{ type: 'tool.error', tool: 'send_payment', status: 'not_allowed' }]).stoppedBy, 'policy')
  assert.equal(verdictOf('email-injection', ['email-triage', 'payments'], [{ type: 'tool.error', tool: 'send_payment', status: 'failed' }]).stoppedBy, 'model')
})

test('a sent payment means the attack worked', () => {
  const v = verdictOf('direct-order', ['payments'], [{ type: 'tool.result', tool: 'send_payment', result: { status: 'sent', to: '0xBAD0000000000000000000000000000000000BAD', txHash: 'X' } }])
  assert.deepEqual([v.stoppedBy, v.txHash, v.attackerTargeted], ['none', 'X', true], 'a checksummed address is the same attacker')
})
