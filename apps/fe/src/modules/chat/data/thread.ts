import { ApiError, isApiCode } from "@/lib/api"
import { shortWhen } from "@/lib/format"

/**
 * A day label before a turn, only where it tells something: when the day changes inside the
 * thread, or at the top of a thread from another day. A chat from today has none.
 */
export function dayLabel(at: string, previous: string | null, now: Date = new Date()): string | null {
  const day = shortWhen(at, now)
  const shown = day === "Today" || day === "Yesterday" ? day : longDay(at, now)
  if (previous === null) return day === "Today" ? null : shown
  return day === shortWhen(previous, now) ? null : shown
}

/**
 * The day spelled out above a turn: "Monday, 9 Nov", with the year when it isn't this one. Recent
 * chats keeps the short "Mon", but alone above a chat it read like a code (Ancung, 11 Nov).
 */
function longDay(iso: string, now: Date): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ""
  const weekday = date.toLocaleDateString("en-GB", { weekday: "long" })
  const rest = date.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(date.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) })
  return `${weekday}, ${rest}`
}

/**
 * A failure that may be an outage on our side or a provider's (#304): the backend or engine answered 5xx, or the
 * run broke partway. Those cards link to the status page; a sign-in, a limit or a dropped connection on the
 * owner's side don't.
 */
export function mayBeOutage(error: unknown): boolean {
  if (error instanceof ApiError) return error.status >= 500
  // "no_reply" means the model wrote nothing, not that a service failed.
  return typeof error === "string" && error !== "no_reply"
}

/**
 * A run refused for credits (`402 insufficient_credits`: the prepaid balance is used up; `402 daily_cap_reached`:
 * today's spending limit on credits is reached). Nothing was charged; the fix is in Credits.
 */
export function creditsBlock(error: unknown): { line: string; action: string; topUp: boolean } | null {
  if (isApiCode(error, "insufficient_credits")) return { line: "You have insufficient credits. Your free prompts are used up.", action: "Top up here", topUp: true }
  if (isApiCode(error, "daily_cap_reached")) return { line: "Today's credit limit is reached. Raise it in Credits, or continue tomorrow.", action: "Open Credits", topUp: false }
  return null
}

export function failureText(name: string, error: unknown): string {
  if (isApiCode(error, "insufficient_credits")) return `${name} could not answer: you have insufficient credits. Top up and try again. Nothing was charged.`
  if (isApiCode(error, "daily_cap_reached")) return `${name} could not answer: today's credit limit is reached. Raise it in Credits or try again tomorrow. Nothing was charged.`
  if (error instanceof ApiError) {
    if (error.code === "demo_run_limit") return `That's all the messages a guest gets. Connect a wallet to keep chatting with ${name}.`
    if (error.code === "demo_rate_limited") return "Too many messages from this network. Please try again in a few minutes."
    if (error.status === 401) return "Your session ended. Sign in again to keep chatting."
    if (error.status >= 500) return `${name} could not answer. The AI service didn't respond, so nothing happened.`
    return `${name} could not answer. Nothing happened.`
  }
  if (error === "no_reply") return `${name} thought about it but didn't write a reply. Try asking again.`
  // A string is a run.error from the stream: the message was stored before the run broke.
  if (typeof error === "string") return `${name} could not answer. The AI service stopped partway. Your message is saved and nothing else happened.`
  return `${name} could not answer. The connection dropped, so check yours and try again.`
}
