// How the wallet's payments read (design W1 Recent activity and W5), from GET …/wallet/payments.
// Money coming in isn't in that list (it only records what the Mind tried to send). No "·" separators (Ancung, 9 Nov).

import { fromUnits, toUnits } from "@/lib/amount"
import { clockTime, formatPaymentAmount, shortAddress, shortWhen } from "@/lib/format"
import type { ApiPayment } from "@/modules/wallet/api"

export type ActivityFilter = "all" | "sent" | "blocked"

export type ActivityLine = {
  title: string
  note: string
  amount: string
  tone: "sent" | "blocked" | "failed" | "waiting"
  badge: string
}

const who = (to: string) => (to ? shortAddress(to) : "a seller")

export function activityLine(p: ApiPayment, now: Date = new Date()): ActivityLine {
  const amount = `${formatPaymentAmount(p.amount)} ${p.token}`
  const when = `${shortWhen(p.at, now)}, ${clockTime(p.at)}`
  const paid = p.message?.startsWith("x402:") ? `Bought ${p.message.slice(5).trim()}` : `Paid ${who(p.to)}`
  switch (p.status) {
    case "sent":
      return { title: paid, note: when, amount: `−${amount}`, tone: "sent", badge: "Sent" }
    case "limit_exceeded":
      return { title: `Tried ${amount} to ${who(p.to)}`, note: `${when}, over your spend limit`, amount, tone: "blocked", badge: "Blocked" }
    case "not_allowed":
      return { title: `Tried ${amount} to ${who(p.to)}`, note: `${when}, the session does not allow it`, amount, tone: "blocked", badge: "Blocked" }
    case "pending":
      return { title: `Paying ${who(p.to)}`, note: when, amount, tone: "waiting", badge: "Waiting" }
    default:
      return { title: `${amount} to ${who(p.to)} didn't go through`, note: `${when}, nothing was sent`, amount, tone: "failed", badge: "Failed" }
  }
}

export function filterActivity(payments: ApiPayment[], filter: ActivityFilter): ApiPayment[] {
  if (filter === "sent") return payments.filter((p) => p.status === "sent")
  if (filter === "blocked") return payments.filter((p) => p.status === "limit_exceeded" || p.status === "not_allowed")
  return payments
}

/** What was sent since 00:00 UTC (the day the wallet session's daily caps count), per token. */
export function spentToday(payments: ApiPayment[], now: Date = new Date()): { token: string; total: string; count: number }[] {
  const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  const byToken = new Map<string, { units: bigint; count: number }>()
  for (const p of payments) {
    if (p.status !== "sent" || new Date(p.at).getTime() < midnight) continue
    const u = toUnits(p.amount, 6) ?? BigInt(0)
    const cur = byToken.get(p.token) ?? { units: BigInt(0), count: 0 }
    byToken.set(p.token, { units: cur.units + u, count: cur.count + 1 })
  }
  return [...byToken].map(([token, v]) => ({ token, total: fromUnits(v.units, 6), count: v.count }))
}
