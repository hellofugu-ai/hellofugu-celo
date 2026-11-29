// What an approval asks, in words, for places outside the web app (Telegram, #208). Ported from the app's approval card so
// both say the same thing: the payment checks from apps/fe `modules/wallet/data/checks.ts` (read against the stored
// policy and balance) and the details of other approvals from apps/fe `modules/runs/data/approvalDetails.ts`. The
// checks mirror what OutLayer enforces in its TEE; they don't replace it, they say in advance what it will do.
// Keep the words in step with those two files.

import { explorerTx } from './chain.ts'

export type Check = { ok: boolean; text: string }
// What the main button does: approve, or fix what would block it first (the app's "fix first" rule). `fund`: the wallet
// holds less than the payment; `renew_session`: the Mind's wallet session expired or was revoked; `change_limits`: the
// amount is over the session's spend cap, which the wallet refuses on chain even if approved.
export type NextStep = 'approve' | 'change_limits' | 'renew_session' | 'fund'
export type Payment = { to: string; amount: string; token: string }
// The parts of `getWallet` (src/wallets.ts) the checks read.
export type WalletView = {
  balances: { symbol: string; amount: string }[] | null
  session: { expired: boolean; revoked: boolean; spendCaps: { symbol: string; limit: string; period: string }[] }
}

const DECIMAL = /^\d+(\.\d+)?$/

// -1, 0 or 1 like a sort comparator; null when either side isn't a plain decimal. No floats, so 18 decimals stay exact.
export function compareAmount(a: string, b: string): -1 | 0 | 1 | null {
  if (!DECIMAL.test(a.trim()) || !DECIMAL.test(b.trim())) return null
  const parts = (v: string) => {
    const [whole = '', frac = ''] = v.trim().split('.')
    return [whole.replace(/^0+/, ''), frac.padEnd(18, '0').slice(0, 18)] as const
  }
  const [aw, af] = parts(a)
  const [bw, bf] = parts(b)
  if (aw.length !== bw.length) return aw.length > bw.length ? 1 : -1
  if (aw !== bw) return aw > bw ? 1 : -1
  return af === bf ? 0 : af > bf ? 1 : -1
}

// "1234.5" -> "1,234.50", like the app's balance.
export function formatAmount(amount: string): string {
  const match = /^(\d+)(?:\.(\d*))?$/.exec(amount.trim())
  if (!match) return amount
  const whole = match[1].replace(/^0+(?=\d)/, '')
  const cents = (match[2] ?? '').padEnd(2, '0').slice(0, 2)
  return `${Number(whole).toLocaleString('en-US')}.${cents}`
}

const PERIOD: Record<string, string> = { minute: 'a minute', hour: 'an hour', day: 'a day', week: 'a week', month: 'a month', year: 'a year' }

export function approvalChecks(payment: Payment, wallet: WalletView | null): { checks: Check[]; next: NextStep } {
  const checks: Check[] = []
  let next: NextStep = 'approve'
  if (!wallet) return { checks, next }

  if (wallet.session.revoked || wallet.session.expired) {
    checks.push({ ok: false, text: `Wallet session ${wallet.session.revoked ? 'revoked' : 'expired'}: grant a new one first` })
    next = 'renew_session'
  }

  const cap = wallet.session.spendCaps.find((c) => c.symbol.toLowerCase() === payment.token.toLowerCase())
  if (!cap) {
    checks.push({ ok: false, text: `The session has no ${payment.token} allowance: blocked even if you approve` })
    if (next === 'approve') next = 'change_limits'
  } else {
    const over = compareAmount(payment.amount, cap.limit) === 1
    const period = PERIOD[cap.period] ?? `per ${cap.period}`
    checks.push(over ? { ok: false, text: `Over your ${cap.limit} ${cap.symbol} ${period} limit: blocked even if you approve` } : { ok: true, text: `Within your ${cap.limit} ${cap.symbol} ${period} limit (checked on chain)` })
    if (over && next === 'approve') next = 'change_limits'
  }

  const bal = wallet.balances?.find((b) => b.symbol.toLowerCase() === payment.token.toLowerCase())
  if (bal) {
    const enough = compareAmount(bal.amount, payment.amount)
    if (enough !== null) {
      checks.push(enough >= 0 ? { ok: true, text: `Enough balance: ${formatAmount(bal.amount)} ${bal.symbol}` } : { ok: false, text: `Not enough balance: ${formatAmount(bal.amount)} ${bal.symbol}` })
      if (enough < 0 && next === 'approve') next = 'fund'
    }
  }
  return { checks, next }
}

// The app's "fix first" button words.
export const fixFirstLabel = (next: Exclude<NextStep, 'approve'>) =>
  next === 'renew_session' ? 'Grant a new session first' : next === 'fund' ? "Add funds to this Mind's wallet first" : 'Change limits first'

// Which of the owner's limits a refused payment broke, read against the wallet session.
export function refusalReasons(payment: Payment, wallet: WalletView | null): string[] {
  if (!wallet) return []
  const reasons: string[] = []
  if (wallet.session.revoked || wallet.session.expired) reasons.push('The wallet session is no longer valid')
  const cap = wallet.session.spendCaps.find((c) => c.symbol.toLowerCase() === payment.token.toLowerCase())
  if (!cap) reasons.push(`No ${payment.token} allowance in the session`)
  else if (compareAmount(payment.amount, cap.limit) === 1) reasons.push(`Over ${cap.limit} ${cap.symbol} ${PERIOD[cap.period] ?? cap.period}`)
  return reasons
}

// The payment a `send_payment` approval asks for, from its args.
export function paymentOf(tool: string, args: unknown): Payment | null {
  if (tool !== 'send_payment') return null
  const a = (args ?? {}) as Record<string, unknown>
  return typeof a.to === 'string' && typeof a.amount === 'string' ? { to: a.to, amount: a.amount, token: typeof a.token === 'string' ? a.token : 'USDT' } : null
}

// Same helpers as apps/fe (lib/format.ts formatPaymentAmount, shortAddress; runs/data/steps.ts chainName).
function formatPaymentAmount(amount: string): string {
  const match = /^(\d+)(?:\.(\d*))?$/.exec(amount.trim())
  if (!match) return amount
  const digits = (match[2] ?? '').padEnd(4, '0').slice(0, 4)
  const shown = digits.slice(2) === '00' ? digits.slice(0, 2) : digits.replace(/0+$/, '')
  return `${Number(match[1].replace(/^0+(?=\d)/, '')).toLocaleString('en-US')}.${shown}`
}
const shortAddress = (address: string) => (/^0x[0-9a-fA-F]{40}$/.test(address) ? `${address.slice(0, 6)}…${address.slice(-4)}` : address)
const CHAIN_NAMES: Record<string, string> = {
  celo: 'Celo', ethereum: 'Ethereum', eth: 'Ethereum', arbitrum: 'Arbitrum', arb: 'Arbitrum', base: 'Base', optimism: 'Optimism',
  op: 'Optimism', polygon: 'Polygon', pol: 'Polygon', bnb: 'BNB Chain', bsc: 'BNB Chain', avalanche: 'Avalanche', avax: 'Avalanche',
  gnosis: 'Gnosis', scroll: 'Scroll', linea: 'Linea',
  '1': 'Ethereum', '10': 'Optimism', '56': 'BNB Chain', '100': 'Gnosis', '137': 'Polygon', '8453': 'Base', '42161': 'Arbitrum',
  '42220': 'Celo', '43114': 'Avalanche', '534352': 'Scroll', '59144': 'Linea',
}
const chainName = (chain: unknown) => (typeof chain === 'string' || typeof chain === 'number' ? CHAIN_NAMES[String(chain).toLowerCase()] ?? String(chain) : null)
const money = (amount: unknown, token: unknown, fallback = 'USDT') => `${str(amount) ? formatPaymentAmount(str(amount)!) : '?'} ${str(token) ?? fallback}`
const hostOf = (url: unknown) => { try { return new URL(String(url)).hostname } catch { return str(url) } }

export type ApprovalDetails = { title: string; lines: { label: string; value: string }[]; note?: string }

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length > 0) : [])

// "Tue 11 Nov, 14:00 to 15:00", or the end's date too when it falls on another day.
export function whenText(start: unknown, end: unknown, timeZone?: string): string | null {
  const s = str(start) ? new Date(start as string) : null
  if (!s || Number.isNaN(s.getTime())) return null
  const day = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone })
  const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone })
  const from = `${day.format(s)}, ${time.format(s)}`
  const e = str(end) ? new Date(end as string) : null
  if (!e || Number.isNaN(e.getTime())) return from
  return day.format(e) === day.format(s) ? `${from} to ${time.format(e)}` : `${from} to ${day.format(e)}, ${time.format(e)}`
}

// A Telegram message holds at most 4096 characters, and a Slack message alone may be 4000 (engine/src/apps.ts), so long
// values are cut here; the card's "Open in app" shows them whole. The app's card (apps/fe) shows them uncut.
export const clip = (v: string, max = 1500) => (v.length > max ? `${v.slice(0, max)}… (${v.length.toLocaleString('en')} characters, the rest in the app)` : v)

// Details for tools other than send_payment, from the tool's own arguments (engine/src/tools.ts input schemas).
// `timeZone` names the clock times are shown on; Telegram sends none, so the caller passes UTC and says so.
export function approvalDetails(tool: string, args: unknown, timeZone?: string): ApprovalDetails | null {
  const a = (args ?? {}) as Record<string, unknown>
  switch (tool) {
    case 'googlecalendar_create_event': {
      const when = whenText(a.start, a.end, timeZone)
      const lines = [when && { label: 'When', value: when }, str(a.location) && { label: 'Where', value: str(a.location)! }]
      return { title: `Add "${str(a.title) ?? 'an event'}" to your calendar`, lines: lines.filter((l) => !!l) as ApprovalDetails['lines'] }
    }
    case 'googlecalendar_create_meeting': {
      const guests = list(a.attendees)
      const when = whenText(a.start, a.end, timeZone)
      const lines: ApprovalDetails['lines'] = []
      if (when) lines.push({ label: 'When', value: when })
      lines.push({ label: 'Guests', value: guests.length ? guests.join(', ') : 'No guests' })
      lines.push({ label: 'Video', value: a.meet === true ? 'A Google Meet link' : 'No video link' })
      if (str(a.location)) lines.push({ label: 'Where', value: str(a.location)! })
      return {
        title: `Schedule "${str(a.title) ?? 'a meeting'}"`,
        lines,
        note: guests.length
          ? `Adds it to your Google Calendar, and Google emails ${guests.length === 1 ? 'this guest' : 'each guest'} an invite in your name.`
          : 'Adds it to your Google Calendar.',
      }
    }
    // Moving an event (#247): the time it has now, as the Mind listed it, and the new one, in the app's words.
    case 'googlecalendar_move_event':
      return {
        title: `Move "${str(a.title) ?? 'an event'}"`,
        lines: [{ label: 'From', value: whenText(a.oldStart, a.oldEnd, timeZone) ?? 'Not read' }, { label: 'To', value: whenText(a.newStart, a.newEnd, timeZone) ?? 'Not given' }],
        note: 'Only the time changes, in your Google Calendar. Nobody is emailed, so tell any guests yourself. If the event has moved since the Mind read it, nothing is changed.',
      }
    case 'gmail_organize': {
      const emails = Array.isArray(a.emails) ? (a.emails as Record<string, unknown>[]) : []
      const n = emails.length
      const noun = n === 1 ? 'email' : 'emails'
      const what = a.action === 'label' ? `Label ${n} ${noun} "${str(a.label) ?? ''}"` : a.action === 'label_and_archive' ? `Label ${n} ${noun} "${str(a.label) ?? ''}" and archive them` : `Archive ${n} ${noun}`
      return {
        title: what,
        lines: emails.map((e, i) => {
          const from = str(e.from)?.replace(/\s*<[^>]*>\s*$/, '').replace(/^"|"$/g, '') || str(e.from) || 'Unknown sender'
          return { label: `${i + 1}`, value: `${from}: ${str(e.subject) ?? '(no subject)'}` }
        }),
        note: a.action === 'label'
          ? `Adds the label in your Gmail; ${n === 1 ? 'it stays' : 'they stay'} in your inbox.`
          : `Takes ${n === 1 ? 'it' : 'them'} out of your inbox; ${n === 1 ? 'it stays' : 'they stay'} in All Mail. Nothing is deleted.`,
      }
    }
    case 'mail_send': {
      const to = list(a.to)
      return { title: `Send "${str(a.subject) ?? 'an email'}"`, lines: [{ label: 'To', value: to.length ? to.join(', ') : 'Nobody yet' }], note: "It goes from your Mind's own email address." }
    }
    // "Email me" in chat (#225): only ever to the owner's own Gmail.
    case 'mail_send_to_owner':
      return {
        title: `Email you "${str(a.subject) ?? 'a note'}"`,
        lines: [{ label: 'Length', value: `${(str(a.text) ?? '').length.toLocaleString('en')} characters` }],
        note: "It goes from your Mind's own email address to the Gmail you connected, and nobody else.",
      }
    // The track skills' apps (#195 to #200): what goes where, so the owner approves this exact change.
    case 'googledocs_create_document':
      return {
        title: `Write "${str(a.title) ?? 'a new Doc'}"`,
        lines: [{ label: 'Length', value: `${(str(a.markdown) ?? '').length.toLocaleString('en')} characters` }],
        note: 'Creates a new Google Doc in your Drive. Nothing is shared.',
      }
    // Adding to an existing Doc (#247): which Doc (its title as the Mind read it), where, and the text itself.
    case 'googledocs_append_text': {
      const text = str(a.text) ?? ''
      return {
        title: `Add to "${str(a.title) ?? 'a Google Doc'}"`,
        lines: [{ label: 'Where', value: 'At the end' }, { label: 'Length', value: `${text.length.toLocaleString('en')} characters` }, { label: 'Text', value: clip(text) || 'Empty' }],
        note: 'Adds this text at the end of your Google Doc. Nothing already in it changes. If the Doc has another title when you approve, nothing is added.',
      }
    }
    // Changing cells (#245): the cells now, as the Mind read them, and what replaces them, in the app's words.
    case 'googlesheets_update_cells': {
      const flat = (v: unknown) => (Array.isArray(v) ? v.flat().map((x) => (x === null || x === undefined || x === '' ? '(empty)' : String(x))).join(', ') : '')
      return {
        title: `Change ${str(a.range) ?? 'cells'} in your Google Sheet`,
        lines: [{ label: 'Now', value: clip(flat(a.oldValues)) || 'Not read' }, { label: 'New', value: clip(flat(a.newValues)) || 'Empty' }],
        note: 'Changes only these cells. "Now" is what the Mind read; if the cells hold something else when you approve, nothing is changed.',
      }
    }
    case 'googlesheets_append_row': {
      const values = Array.isArray(a.values) ? a.values.map((v) => (v === null || v === undefined ? '' : String(v))) : []
      return {
        title: `Add a row to "${str(a.sheet) ?? 'a sheet'}"`,
        lines: [{ label: 'Row', value: values.length ? clip(values.join(', ')) : 'Empty' }],
        note: 'Adds one row at the end of your Google Sheet. Nothing else changes.',
      }
    }
    case 'notion_create_page': {
      const length = (str(a.markdown) ?? '').length
      return {
        title: `Add the page "${str(a.title) ?? 'Untitled'}" to Notion`,
        lines: [{ label: 'Length', value: length ? `${length.toLocaleString('en')} characters` : 'Empty page' }],
        note: 'Creates a new page under the one you shared, with this text. Nothing else changes.',
      }
    }
    case 'notion_add_row': {
      const props = Array.isArray(a.properties) ? (a.properties as Record<string, unknown>[]) : []
      return {
        title: 'Add a row to a Notion database',
        lines: props.slice(0, 8).map((p, i) => ({ label: str(p.name) ?? `${i + 1}`, value: clip(str(p.value) ?? 'Empty', 300) })),
        note: "Adds one row. Existing rows don't change.",
      }
    }
    // Changing a Notion row (#247): each property as the Mind read it and what replaces it, in the app's words.
    case 'notion_update_row': {
      const props = Array.isArray(a.properties) ? (a.properties as Record<string, unknown>[]) : []
      return {
        title: `Change "${str(a.rowTitle) ?? 'a row'}" in Notion`,
        lines: props.slice(0, 8).map((p, i) => ({ label: str(p.name) ?? `${i + 1}`, value: `${clip(str(p.oldValue) ?? '(empty)', 300)} → ${clip(str(p.newValue) ?? '(empty)', 300)}` })),
        note: 'Changes only these properties of this row. The old value is what the Mind read; if the row holds something else when you approve, nothing is changed.',
      }
    }
    case 'slack_send_message':
      return {
        title: `Post to ${str(a.channel)?.replace(/^#?/, '#') ?? 'Slack'}`,
        lines: [{ label: 'Message', value: clip(str(a.text) ?? '') }],
        note: 'Posted to Slack as you.',
      }
    // Zoom (#246): a meeting with a join link in the owner's Zoom; nobody is invited.
    case 'zoom_create_meeting': {
      const minutes = typeof a.minutes === 'number' && a.minutes > 0 ? a.minutes : null
      const start = str(a.start) ? Date.parse(a.start as string) : NaN
      const when = whenText(a.start, minutes && !Number.isNaN(start) ? new Date(start + minutes * 60_000).toISOString() : null, timeZone)
      const lines: ApprovalDetails['lines'] = []
      if (when) lines.push({ label: 'When', value: when })
      if (minutes) lines.push({ label: 'Length', value: `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}` })
      lines.push({ label: 'Guests', value: 'Nobody is invited' })
      return {
        title: `Schedule the Zoom meeting "${str(a.topic) ?? 'a meeting'}"`,
        lines,
        note: 'Creates the meeting in your Zoom with a join link. Nobody is emailed; share the link yourself.',
      }
    }
    // Paying from the owner's Altana wallet on Celo, ported word for word from apps/fe runs/data/approvalDetails.ts.
    case 'market_hire': {
      const input = a.input && typeof a.input === 'object' ? JSON.stringify(a.input) : ''
      const lines: ApprovalDetails['lines'] = [
        { label: 'Agent', value: str(a.id) ?? 'Not given' },
        { label: 'At most', value: `${str(a.maxUsd) ? formatPaymentAmount(str(a.maxUsd)!) : '?'} USD` },
      ]
      if (input && input !== '{}') lines.push({ label: 'Request', value: input.length > 300 ? `${input.slice(0, 300)}…` : input })
      return {
        title: `Pay up to ${str(a.maxUsd) ? formatPaymentAmount(str(a.maxUsd)!) : '?'} USD to hire ${str(a.id) ?? 'an agent'}`,
        lines,
        note: 'Paid in a stablecoin from your wallet over x402, for this one request. If the agent asks more, nothing is paid. Its answer comes from another agent.',
      }
    }
    case 'pay_x402': {
      const lines: ApprovalDetails['lines'] = [
        { label: 'Website', value: str(a.url) ?? 'Not given' },
        { label: 'At most', value: `${str(a.maxAmount) ? formatPaymentAmount(str(a.maxAmount)!) : '?'} USD` },
      ]
      if (str(a.body)) lines.push({ label: 'Sends', value: `${str(a.body)!.length.toLocaleString('en')} characters` })
      return {
        title: `Pay up to ${str(a.maxAmount) ? formatPaymentAmount(str(a.maxAmount)!) : '?'} USD to ${hostOf(a.url) ?? 'a website'}`,
        lines,
        note: 'Paid in a stablecoin from your wallet over x402, for this one request. If the website asks more, nothing is paid.',
      }
    }
    case 'fx_swap':
      return {
        title: `Convert ${money(a.amount, a.sell)} to ${str(a.buy) ?? 'another stablecoin'}`,
        lines: [
          { label: 'Sell', value: money(a.amount, a.sell) },
          { label: 'Buy', value: str(a.buy) ?? 'Not given' },
        ],
        note: 'One transaction from your wallet through Textile FX, at the rate quoted when it runs.',
      }
    case 'bridge_send': {
      const chain = chainName(a.toChain) ?? 'another chain'
      return {
        title: `Move ${money(a.amount, a.token)} to ${chain}`,
        lines: [
          { label: 'Arrives as', value: str(a.toToken) ?? str(a.token) ?? 'USDT' },
          { label: 'To', value: str(a.recipient) ? shortAddress(str(a.recipient)!) : `Your same wallet on ${chain}` },
        ],
        note: 'Sent from your wallet through LI.FI. The quote shows the fees and how long it takes to arrive.',
      }
    }
    case 'topup_credits':
      return {
        title: `Add ${money(a.amount, a.token)} to your credits`,
        lines: [],
        note: 'Paid from your wallet to HelloFugu. Credits pay for each reply.',
      }
    default:
      return null
  }
}

// A testnet transaction on NearBlocks (the explorer docs.near.org links for testnet; the app links the same).
export const explorerTxUrl = (txHash: string) => explorerTx(txHash)
