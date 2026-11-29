// Small display helpers shared across screens.

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * A short "when" for lists like Recent chats: "Today", "Yesterday", a weekday within the last
 * week ("Mon"), otherwise a date ("7 Nov"). Uses the viewer's local calendar days.
 */
export function shortWhen(iso: string, now: Date = new Date()): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ""
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  const days = Math.round((startOf(now) - startOf(date)) / DAY_MS)
  if (days <= 0) return "Today"
  if (days === 1) return "Yesterday"
  if (days < 7) return date.toLocaleDateString("en-GB", { weekday: "short" })
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short" })
}

/**
 * A token amount for display: two decimals, rounded down so a balance is never shown higher
 * than it is ("0.979910726975" -> "0.97", "42" -> "42.00"). Works on the decimal string, no floats.
 */
export function formatAmount(amount: string): string {
  const match = /^(\d+)(?:\.(\d*))?$/.exec(amount.trim())
  if (!match) return amount
  const whole = match[1].replace(/^0+(?=\d)/, "")
  const cents = (match[2] ?? "").padEnd(2, "0").slice(0, 2)
  return `${Number(whole).toLocaleString("en-US")}.${cents}`
}

/**
 * A payment amount: two decimals like `formatAmount`, but up to four when the cents would hide it, so a
 * 0.001 payment reads "0.001", not "0.00" (Axel, 13 Nov: "-0.00" on the Wallet screen).
 * Still rounded down, never up. Balances keep `formatAmount`.
 */
export function formatPaymentAmount(amount: string): string {
  const match = /^(\d+)(?:\.(\d*))?$/.exec(amount.trim())
  if (!match) return amount
  const digits = (match[2] ?? "").padEnd(4, "0").slice(0, 4)
  const shown = digits.slice(2) === "00" ? digits.slice(0, 2) : digits.replace(/0+$/, "")
  return `${Number(match[1].replace(/^0+(?=\d)/, "")).toLocaleString("en-US")}.${shown}`
}

/** A clock time for chat messages, in the viewer's own format ("10:42"). */
export function clockTime(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
}

/** A transaction on the active chain's explorer (from GET /v1/chain; `useChainInfo()` gives `explorer`). */
export function explorerTxUrl(explorer: string, txHash: string): string {
  return `${explorer.replace(/\/+$/, "")}/tx/${encodeURIComponent(txHash)}`
}

/** A short 0x address for display: 0x1234…abcd. */
export function shortAddress(address: string): string {
  return /^0x[0-9a-fA-F]{40}$/.test(address) ? `${address.slice(0, 6)}…${address.slice(-4)}` : address
}

