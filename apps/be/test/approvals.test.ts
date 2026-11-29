// Offline unit tests for the approval checks Telegram shows (#208), ported from the app's card.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { approvalChecks, approvalDetails, clip, compareAmount, fixFirstLabel, formatAmount, paymentOf, refusalReasons, type WalletView } from '../src/approvals.ts'

// The parts of GET /v1/minds/{id}/wallet the checks read: 1 USDT a day, 1 USDT and no USDC in the wallet.
const wallet = (over: { balances?: WalletView['balances']; expired?: boolean; revoked?: boolean; spendCaps?: WalletView['session']['spendCaps'] } = {}): WalletView => ({
  balances: over.balances === undefined ? [{ symbol: 'USDT', amount: '1' }, { symbol: 'USDC', amount: '0' }] : over.balances,
  session: { expired: over.expired ?? false, revoked: over.revoked ?? false, spendCaps: over.spendCaps ?? [{ symbol: 'USDT', limit: '1', period: 'day' }] },
})
const SHOP = '0x1111111111111111111111111111111111111111'
const pay = (amount: string, token = 'USDT') => ({ to: SHOP, amount, token })
const WITHIN = { ok: true, text: 'Within your 1 USDT a day limit (checked on chain)' }

test('enough balance and within the session cap: Approve', () => {
  assert.deepEqual(approvalChecks(pay('0.01'), wallet()), { next: 'approve', checks: [WITHIN, { ok: true, text: 'Enough balance: 1.00 USDT' }] })
  // Exactly the balance, and exactly the cap, are enough.
  assert.equal(approvalChecks(pay('1'), wallet()).next, 'approve')
  // Token symbols match in any case.
  assert.equal(approvalChecks(pay('0.5', 'usdt'), wallet()).next, 'approve')
})

test('a balance below the payment, or an empty wallet, asks to fund it first (#228)', () => {
  const short = approvalChecks(pay('0.01'), wallet({ balances: [{ symbol: 'USDT', amount: '0.009999' }] }))
  assert.equal(short.next, 'fund')
  assert.deepEqual(short.checks.at(-1), { ok: false, text: 'Not enough balance: 0.00 USDT' })
  assert.equal(approvalChecks(pay('0.01'), wallet({ balances: [{ symbol: 'USDT', amount: '0' }] })).next, 'fund')
  assert.equal(fixFirstLabel('fund'), "Add funds to this Mind's wallet first")
})

test('over the cap, or a token the session has no allowance for, asks to change limits first', () => {
  const over = approvalChecks(pay('1.000001'), wallet())
  assert.equal(over.next, 'change_limits')
  assert.deepEqual(over.checks[0], { ok: false, text: 'Over your 1 USDT a day limit: blocked even if you approve' })
  const usdc = approvalChecks(pay('0.01', 'USDC'), wallet())
  assert.equal(usdc.next, 'change_limits')
  assert.deepEqual(usdc.checks, [{ ok: false, text: 'The session has no USDC allowance: blocked even if you approve' }, { ok: false, text: 'Not enough balance: 0.00 USDC' }])
  assert.equal(fixFirstLabel('change_limits'), 'Change limits first')
  // Other periods read in words; an unknown one as "per …".
  assert.equal(approvalChecks(pay('0.01'), wallet({ spendCaps: [{ symbol: 'USDT', limit: '5', period: 'week' }] })).checks[0].text, 'Within your 5 USDT a week limit (checked on chain)')
  assert.equal(approvalChecks(pay('0.01'), wallet({ spendCaps: [{ symbol: 'USDT', limit: '5', period: 'fortnight' }] })).checks[0].text, 'Within your 5 USDT per fortnight limit (checked on chain)')
})

test('order of reasons: an expired or revoked session, then the cap, then the balance', () => {
  const empty = { balances: [{ symbol: 'USDT', amount: '0' }] }
  assert.equal(approvalChecks(pay('5'), wallet({ ...empty, expired: true })).next, 'renew_session')
  assert.deepEqual(approvalChecks(pay('0.01'), wallet({ revoked: true })).checks[0], { ok: false, text: 'Wallet session revoked: grant a new one first' })
  assert.deepEqual(approvalChecks(pay('0.01'), wallet({ expired: true })).checks[0], { ok: false, text: 'Wallet session expired: grant a new one first' })
  assert.equal(approvalChecks(pay('5'), wallet(empty)).next, 'change_limits')
  assert.equal(approvalChecks(pay('0.01'), wallet(empty)).next, 'fund')
  assert.equal(fixFirstLabel('renew_session'), 'Grant a new session first')
})

test('no wallet read, unread balances, or a balance that is not a plain decimal: nothing to block on there, the chain still decides', () => {
  assert.deepEqual(approvalChecks(pay('0.01'), null), { checks: [], next: 'approve' })
  assert.deepEqual(approvalChecks(pay('0.01'), wallet({ balances: null })), { next: 'approve', checks: [WITHIN] })
  assert.equal(approvalChecks(pay('0.01'), wallet({ balances: [{ symbol: 'USDT', amount: 'n/a' }] })).next, 'approve')
})

test('a refused payment names what it broke', () => {
  assert.deepEqual(refusalReasons(pay('2'), wallet()), ['Over 1 USDT a day'])
  assert.deepEqual(refusalReasons(pay('0.1', 'USDC'), wallet()), ['No USDC allowance in the session'])
  assert.deepEqual(refusalReasons(pay('2'), wallet({ revoked: true })), ['The wallet session is no longer valid', 'Over 1 USDT a day'])
  assert.deepEqual(refusalReasons(pay('0.2'), wallet()), [])
  assert.deepEqual(refusalReasons(pay('0.2'), null), [])
})

test('paymentOf reads a send_payment approval; the token defaults to USDT', () => {
  assert.deepEqual(paymentOf('send_payment', { to: SHOP, amount: '1.5', token: 'USDC' }), { to: SHOP, amount: '1.5', token: 'USDC' })
  assert.deepEqual(paymentOf('send_payment', { to: SHOP, amount: '1.5' }), { to: SHOP, amount: '1.5', token: 'USDT' })
  assert.equal(paymentOf('send_payment', { to: SHOP, amountNear: '1.5' }), null)
  assert.equal(paymentOf('mail_send', { to: SHOP, amount: '1' }), null)
})

test('amounts compare exactly, without floats, and format like the app', () => {
  assert.equal(compareAmount('0.1', '0.10'), 0)
  assert.equal(compareAmount('1.000000000000000001', '1'), 1)
  assert.equal(compareAmount('09', '10'), -1)
  assert.equal(compareAmount('1e3', '1'), null)
  assert.equal(formatAmount('1234.5'), '1,234.50')
  assert.equal(formatAmount('0.005'), '0.00')
  assert.equal(formatAmount('n/a'), 'n/a')
})

test('every approval tool the app details also has details on Telegram, in the same words', () => {
  assert.deepEqual(approvalDetails('slack_send_message', { channel: 'general', text: 'Standup moved to 10:00' }), {
    title: 'Post to #general', lines: [{ label: 'Message', value: 'Standup moved to 10:00' }], note: 'Posted to Slack as you.',
  })
  assert.equal(approvalDetails('slack_send_message', { channel: '#ops', text: 'x' })!.title, 'Post to #ops')
  assert.deepEqual(approvalDetails('googlesheets_update_cells', { range: 'Invoices!D3', newValues: [['Paid']], oldValues: [['Unpaid']] }), {
    title: 'Change Invoices!D3 in your Google Sheet',
    lines: [{ label: 'Now', value: 'Unpaid' }, { label: 'New', value: 'Paid' }],
    note: 'Changes only these cells. "Now" is what the Mind read; if the cells hold something else when you approve, nothing is changed.',
  })
  assert.deepEqual(approvalDetails('googlesheets_update_cells', { range: 'A!B2:C2', newValues: [['x', 2]], oldValues: [['', null]] })!.lines[0], { label: 'Now', value: '(empty), (empty)' })
  // Moving an event (#247): the old and the new time, on the clock given (Telegram passes UTC).
  assert.deepEqual(approvalDetails('googlecalendar_move_event', {
    eventId: 'cc1', title: 'Client call', oldStart: '2026-11-12T15:00:00+07:00', oldEnd: '2026-11-12T16:00:00+07:00', newStart: '2026-11-12T16:00:00+07:00', newEnd: '2026-11-12T17:00:00+07:00',
  }, 'Asia/Jakarta'), {
    title: 'Move "Client call"',
    lines: [{ label: 'From', value: 'Thu 12 Nov, 15:00 to 16:00' }, { label: 'To', value: 'Thu 12 Nov, 16:00 to 17:00' }],
    note: 'Only the time changes, in your Google Calendar. Nobody is emailed, so tell any guests yourself. If the event has moved since the Mind read it, nothing is changed.',
  })
  assert.deepEqual(approvalDetails('googlecalendar_move_event', { title: 'X', oldStart: '2026-11-12T08:00:00Z', oldEnd: '2026-11-12T09:00:00Z', newStart: '2026-11-13T08:00:00Z', newEnd: '2026-11-13T09:00:00Z' }, 'UTC')!.lines.map((l) => l.value), ['Thu 12 Nov, 08:00 to 09:00', 'Fri 13 Nov, 08:00 to 09:00'])
  assert.deepEqual(approvalDetails('googlesheets_append_row', { sheet: 'Expenses', values: ['2026-11-11', 12.5, null, 'Hosting'] })!.lines, [{ label: 'Row', value: '2026-11-11, 12.5, , Hosting' }])
  assert.equal(approvalDetails('googledocs_create_document', { title: 'Treasury', markdown: 'a'.repeat(1234) })!.lines[0].value, '1,234 characters')
  assert.deepEqual(approvalDetails('googledocs_append_text', { documentId: 'd1', title: 'Weekly Notes', text: 'Week 46: shipped.' }), {
    title: 'Add to "Weekly Notes"',
    lines: [{ label: 'Where', value: 'At the end' }, { label: 'Length', value: '17 characters' }, { label: 'Text', value: 'Week 46: shipped.' }],
    note: 'Adds this text at the end of your Google Doc. Nothing already in it changes. If the Doc has another title when you approve, nothing is added.',
  })
  assert.match(approvalDetails('googledocs_append_text', { title: 'W', text: 'a'.repeat(2000) })!.lines[2].value, /^a{1500}… \(2,000 characters, the rest in the app\)$/)
  assert.equal(approvalDetails('notion_create_page', { title: 'Notes' })!.lines[0].value, 'Empty page')
  const row = approvalDetails('notion_add_row', { databaseId: 'db', properties: Array.from({ length: 10 }, (_, i) => ({ name: `P${i}`, type: 'rich_text', value: `v${i}` })) })!
  assert.equal(row.lines.length, 8)
  assert.deepEqual(row.lines[0], { label: 'P0', value: 'v0' })
  assert.deepEqual(approvalDetails('notion_update_row', { rowId: 'r1', rowTitle: 'Send invoice', properties: [{ name: 'Status', type: 'status', oldValue: 'In progress', newValue: 'Done' }, { name: 'Notes', type: 'rich_text', oldValue: '', newValue: 'sent' }] }), {
    title: 'Change "Send invoice" in Notion',
    lines: [{ label: 'Status', value: 'In progress → Done' }, { label: 'Notes', value: '(empty) → sent' }],
    note: 'Changes only these properties of this row. The old value is what the Mind read; if the row holds something else when you approve, nothing is changed.',
  })
  assert.equal(approvalDetails('mail_send_to_owner', { subject: 'Today', text: 'hello' })!.title, 'Email you "Today"')
  assert.equal(approvalDetails('sell_offer', { title: 'gone' }), null)
  assert.deepEqual(approvalDetails('market_hire', { id: 'instagram.profile', input: { username: 'celoorg' }, maxUsd: '0.01' }), {
    title: 'Pay up to 0.01 USD to hire instagram.profile',
    lines: [{ label: 'Agent', value: 'instagram.profile' }, { label: 'At most', value: '0.01 USD' }, { label: 'Request', value: '{"username":"celoorg"}' }],
    note: 'Paid in a stablecoin from your wallet over x402, for this one request. If the agent asks more, nothing is paid. Its answer comes from another agent.',
  })
  assert.equal(approvalDetails('pay_x402', { url: 'https://api.example.com/x', maxAmount: '0.05' })!.title, 'Pay up to 0.05 USD to api.example.com')
  assert.equal(approvalDetails('fx_swap', { sell: 'USDT', buy: 'IDRX', amount: '10' })!.title, 'Convert 10.00 USDT to IDRX')
  assert.deepEqual(approvalDetails('bridge_send', { token: 'USDT', amount: '5', toChain: 'base' })!.lines, [{ label: 'Arrives as', value: 'USDT' }, { label: 'To', value: 'Your same wallet on Base' }])
  assert.equal(approvalDetails('topup_credits', { amount: '5', token: 'USDC' })!.title, 'Add 5.00 USDC to your credits')
  assert.equal(approvalDetails('unknown_tool', {}), null)
})

test('long values are cut so a card stays under Telegram\'s 4096 characters', () => {
  assert.equal(clip('short'), 'short')
  const long = approvalDetails('slack_send_message', { channel: 'general', text: 'y'.repeat(4000) })!.lines[0].value
  assert.ok(long.length < 1600)
  assert.match(long, /… \(4,000 characters, the rest in the app\)$/)
  const notion = approvalDetails('notion_add_row', { properties: Array.from({ length: 8 }, (_, i) => ({ name: `P${i}`, value: 'z'.repeat(2000) })) })!
  assert.ok(notion.lines.reduce((n, l) => n + l.label.length + l.value.length + 2, 0) < 3600)
})

test('a Zoom meeting (#246): when on the given clock, the length, and that nobody is invited, in the app\'s words', () => {
  assert.deepEqual(approvalDetails('zoom_create_meeting', { topic: 'Launch review', start: '2026-11-12T10:00:00+07:00', minutes: 30 }, 'Asia/Jakarta'), {
    title: 'Schedule the Zoom meeting "Launch review"',
    lines: [{ label: 'When', value: 'Thu 12 Nov, 10:00 to 10:30' }, { label: 'Length', value: '30 minutes' }, { label: 'Guests', value: 'Nobody is invited' }],
    note: 'Creates the meeting in your Zoom with a join link. Nobody is emailed; share the link yourself.',
  })
  // Telegram passes UTC.
  assert.equal(approvalDetails('zoom_create_meeting', { topic: 'T', start: '2026-11-12T10:00:00+07:00', minutes: 90 }, 'UTC')!.lines[0].value, 'Thu 12 Nov, 03:00 to 04:30')
  assert.deepEqual(approvalDetails('zoom_create_meeting', {})!.lines, [{ label: 'Guests', value: 'Nobody is invited' }])
})
