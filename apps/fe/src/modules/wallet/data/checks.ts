// The plain checks on an approval card (design A1): read the payment against the wallet session the owner granted
// (still active, the token's daily spend cap, the balance) before the owner answers. The session's caps are enforced
// on chain; these checks don't replace that, they say in advance what the wallet will do.

import { compareAmount, fromUnits, toUnits } from "@/lib/amount"
import { formatAmount } from "@/lib/format"
import type { ApiWallet, SpendCap } from "@/modules/wallet/api"

export type Check = { ok: boolean; text: string }

/** What the main button does: approve, or fix what would block it first. */
export type NextStep = "approve" | "change_limits" | "renew_session" | "fund"

export type ApprovalChecks = { checks: Check[]; next: NextStep }

type PaymentLike = { to: string; amount: string; token: string }

const DECIMALS = 6
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** The session's daily cap for a token (by symbol or token address), if it has one. */
export function capFor(wallet: Pick<ApiWallet, "session">, token: string): SpendCap | undefined {
  return wallet.session.spendCaps.find((c) => same(c.symbol, token) || (c.token !== null && same(c.token, token)))
}

/** Whether the Mind may still act from the wallet: the session is neither revoked nor past its end. */
export function sessionActive(wallet: Pick<ApiWallet, "session">, now: Date = new Date()): boolean {
  const s = wallet.session
  if (s.revoked || s.expired) return false
  const ends = new Date(s.expiresAt).getTime()
  return Number.isNaN(ends) || ends > now.getTime()
}

const capText = (cap: SpendCap) => `${formatAmount(cap.limit)} ${cap.symbol} a ${cap.period || "day"}`

/**
 * @param spentToday what the Mind already sent today in this token (from the wallet's payments,
 *   `spentToday` in data/activity.ts); without it the cap check reads the payment alone.
 */
export function approvalChecks(payment: PaymentLike, wallet: ApiWallet | null, spentToday?: string, now: Date = new Date()): ApprovalChecks {
  const checks: Check[] = []
  let next: NextStep = "approve"
  if (!wallet) return { checks, next }

  if (!sessionActive(wallet, now)) {
    checks.push({ ok: false, text: wallet.session.revoked ? "Session revoked: blocked until you grant a new one" : "Session ended: blocked until you grant a new one" })
    next = "renew_session"
  }

  const cap = capFor(wallet, payment.token)
  if (!cap) {
    checks.push({ ok: false, text: `The session has no spend limit for ${payment.token}: blocked even if you approve` })
    if (next === "approve") next = "change_limits"
  } else {
    const after = toUnits(payment.amount, DECIMALS)
    const before = spentToday ? toUnits(spentToday, DECIMALS) : BigInt(0)
    const limit = toUnits(cap.limit, DECIMALS)
    if (after !== null && before !== null && limit !== null) {
      const over = before + after > limit
      const left = limit > before ? fromUnits(limit - before, DECIMALS) : "0"
      checks.push(
        over
          ? { ok: false, text: `Over your ${capText(cap)} limit (${formatAmount(left)} left): blocked even if you approve` }
          : { ok: true, text: `Within your ${capText(cap)} limit` }
      )
      if (over && next === "approve") next = "change_limits"
    }
  }

  const held = wallet.balances?.find((b) => same(b.symbol, payment.token))
  if (wallet.balances) {
    const amount = held?.amount ?? "0"
    const enough = compareAmount(amount, payment.amount)
    if (enough !== null) {
      const balance = `${formatAmount(amount)} ${payment.token}`
      checks.push(enough >= 0 ? { ok: true, text: `Enough balance: ${balance}` } : { ok: false, text: `Not enough balance: ${balance}` })
      // Approving can't go through: offer to add funds instead (#228, as apps/be/src/approvals.ts and Telegram do).
      if (enough < 0 && next === "approve") next = "fund"
    }
  }

  return { checks, next }
}

/**
 * Why the wallet session refused a payment, in plain words with the cap it broke when it was one. `limit_exceeded`:
 * over a daily spend cap; `not_allowed`: the session doesn't allow the call (revoked, ended, a token or contract the
 * owner didn't allow).
 */
export function refusalReasons(payment: PaymentLike, status: "limit_exceeded" | "not_allowed", wallet: ApiWallet | null): string[] {
  if (status === "limit_exceeded") {
    const cap = wallet ? capFor(wallet, payment.token) : undefined
    return [cap ? `Over your ${capText(cap)} spend limit` : "Over your daily spend limit"]
  }
  if (wallet && !sessionActive(wallet)) return [wallet.session.revoked ? "The session was revoked" : "The session has ended"]
  if (wallet && !capFor(wallet, payment.token)) return [`The session does not allow ${payment.token}`]
  return ["The session does not allow this payment"]
}

/** The session's daily caps in one phrase ("10 USDT and 10 USDC"), or null without a wallet or caps. */
export function capsText(wallet: Pick<ApiWallet, "session"> | null | undefined): string | null {
  const caps = wallet?.session.spendCaps ?? []
  return caps.length ? caps.map((c) => `${formatAmount(c.limit)} ${c.symbol}`).join(" and ") : null
}
