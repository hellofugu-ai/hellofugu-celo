// How a tool step reads in the chat (Ancung, 9 Nov: the Mind's work shows in the reply itself,
// not in a separate live view): what it is doing ("Checking the balance..."), what it did
// ("Checked the balance") with a short result ("12.50 USDT"), or that it didn't work.
// No "·" separators: the result is set apart by its colour.

import { formatAmount, formatPaymentAmount, shortAddress } from "@/lib/format"
import { paymentOf, paymentText, type ToolStep } from "@/modules/runs/data/events"
import { TOOLS, type StepOrb } from "@/modules/runs/data/tools"
import { skillCopy } from "@/modules/skills/data/skills"


/** Plain words for what a tool is doing (an approval card's title); unknown tools get a neutral line. */
export function toolLabel(tool: string): string {
  return TOOLS[tool]?.doing ?? "Using a tool"
}



export type { StepOrb }

/** Which orb a running step shows; waiting for the owner listens. */
export function stepOrb(step: Pick<ToolStep, "tool" | "status">): StepOrb {
  // Waiting for the owner: a waveform rolling, as if listening.
  if (step.status === "awaiting_approval") return "listening"
  return TOOLS[step.tool]?.orb ?? "working"
}

/**
 * Chains in people's words (Axel, #282: "on Arb" read like a code), by the names the bridge tools take
 * (`toChain`) and by EVM chain id (a LI.FI quote's `to.chainId`). One not listed shows as it is.
 */
export const CHAIN_NAMES: Record<string, string> = {
  celo: "Celo", ethereum: "Ethereum", eth: "Ethereum", arbitrum: "Arbitrum", arb: "Arbitrum", base: "Base", optimism: "Optimism",
  op: "Optimism", polygon: "Polygon", pol: "Polygon", bnb: "BNB Chain", bsc: "BNB Chain", avalanche: "Avalanche", avax: "Avalanche",
  gnosis: "Gnosis", scroll: "Scroll", linea: "Linea",
  "1": "Ethereum", "10": "Optimism", "56": "BNB Chain", "100": "Gnosis", "137": "Polygon", "8453": "Base", "42161": "Arbitrum",
  "42220": "Celo", "43114": "Avalanche", "534352": "Scroll", "59144": "Linea",
}

/** A chain's name from a bridge tool's `toChain` or a chain id; one not listed as it is. */
export function chainName(chain: unknown): string | null {
  if (typeof chain !== "string" && typeof chain !== "number") return null
  const key = String(chain).toLowerCase()
  return CHAIN_NAMES[key] ?? String(chain)
}

/** A token amount cut (never rounded up) to two decimals, or to its first figures when smaller: "49.984601" -> "49.98", "0.004512" -> "0.0045". */
export function shortAmount(amount: string): string {
  const m = amount.match(/^(\d+)(?:\.(\d+))?$/)
  if (!m) return amount
  const [, whole, frac = ""] = m
  const two = frac.slice(0, 2).replace(/0+$/, "")
  if (whole !== "0" || !frac) return two ? `${whole}.${two}` : whole
  const lead = frac.search(/[1-9]/)
  return lead < 0 ? "0" : `0.${frac.slice(0, Math.max(2, lead + 2))}`
}

export type StepText = { label: string; detail: string | null; tone: "doing" | "done" | "failed" | "stopped" }

export function stepText(step: ToolStep): StepText {
  const { doing, done } = TOOLS[step.tool] ?? { doing: "Using a tool", done: "Used a tool" }
  if (step.status === "running" || step.status === "awaiting_approval") return { label: `${doing}...`, detail: null, tone: "doing" }
  if (step.status === "ok") return { label: done, detail: summary(step), tone: "done" }
  if (step.status === "declined") return { label: doing, detail: "you declined", tone: "failed" }
  if (step.status === "stopped") return { label: doing, detail: "stopped", tone: "stopped" }
  // The wallet session refused it on chain: nothing left the wallet.
  if (step.status === "limit_exceeded") return { label: doing, detail: "over the spend limit, nothing sent", tone: "failed" }
  if (step.status === "not_allowed") return { label: doing, detail: "not allowed by the wallet, nothing sent", tone: "failed" }
  return { label: doing, detail: "failed", tone: "failed" }
}

const count = (n: unknown, one: string, many: string) => (Array.isArray(n) ? `${n.length} ${n.length === 1 ? one : many}` : null)
const text = (v: unknown) => (typeof v === "string" && v ? v : null)
type Coin = { symbol?: unknown; token?: unknown; amount?: unknown }
/** "12.50 USDT" from a `{ amount, token }` or `{ amount, symbol }`, or null. */
const coin = (c: Coin | null | undefined, format: (amount: string) => string = formatPaymentAmount) => {
  const amount = text(c?.amount)
  const token = text(c?.token) ?? text(c?.symbol)
  return amount && token ? `${format(amount)} ${token}` : null
}

/** A few words from the tool's result (engine/src/tools.ts output schemas), or null. */
function summary(step: ToolStep): string | null {
  const r = (step.result ?? {}) as Record<string, unknown>
  const a = (step.args ?? {}) as Record<string, unknown>
  switch (step.tool) {
    // The stablecoins the owner's wallet holds ("12.50 USDT, 3.00 USDC"), the empty ones left out unless all are.
    case "get_balance": {
      const all = Array.isArray(r.balances) ? (r.balances as Coin[]) : []
      const held = all.filter((b) => Number(b.amount) > 0)
      const shown = (held.length ? held : all.slice(0, 1)).map((b) => coin(b, formatAmount)).filter(Boolean)
      return shown.length ? shown.join(", ") : coin(r.native as Coin, formatAmount)
    }
    case "list_payments":
      return count(r.payments, "payment", "payments")
    // A sent payment: how much, to whom. A refusal or a failure never reaches here (its own status).
    case "send_payment": {
      const p = paymentOf(step)
      if (!p) return null
      return r.status === "pending" ? `${paymentText(p)}, pending` : `${paymentText(p)} to ${shortAddress(p.to)}`
    }
    case "split_amount":
      return count(r.shares, "share", "shares")
    case "check_address": {
      const address = text(r.address) ?? text(a.address)
      if (!address) return null
      return `${shortAddress(address)}, ${r.isContract === true ? "a contract" : "a wallet"}`
    }
    case "check_transfer":
      if (r.status === "not_found") return "Transaction not found"
      if (r.status === "failed") return "Not paid"
      if (r.status !== "succeeded") return null
      if (r.toThisMindsWallet === false) return "Not paid to this wallet"
      return r.coversAmount === true ? "Paid in full" : "Paid, but not the full amount"
    // The agent marketplace on Celo: how many services matched, and what one request cost.
    case "market_search":
      return count(r.agents, "agent", "agents")
    case "market_hire":
    case "pay_x402": {
      if (r.paid !== true) return r.reason === "over_max_amount" ? "not paid, over the price you approved" : "not paid"
      const price = coin(r.price as Coin)
      return price ? `${price} paid` : "paid"
    }
    // Textile FX: what the owner gets (a quote) or got (a swap).
    case "fx_quote":
    case "fx_swap": {
      const got = coin(r.buy as Coin, formatAmount)
      if (got) return got
      return step.tool === "fx_swap" ? "not converted" : "No quote right now"
    }
    // LI.FI: what arrives where, short enough for a phone's line.
    case "bridge_quote":
    case "bridge_send": {
      const to = r.to as { chainId?: number; token?: string; amount?: string } | undefined
      if (!to?.amount) return step.tool === "bridge_send" ? "not sent" : "No route right now"
      const chain = chainName(to.chainId ?? a.toChain) ?? "the other chain"
      return [shortAmount(to.amount), to.token, "on", chain].filter(Boolean).join(" ")
    }
    case "topup_credits":
      return r.status === "topped_up" ? coin(r as Coin) ?? coin(a as Coin) : "not added"
    // Google Sheets (#195, #249): which cells, so "Changed cells" says where (Ancung, 11 Nov).
    case "googlesheets_find_spreadsheets":
      return count(r.spreadsheets, "spreadsheet", "spreadsheets")
    case "googlesheets_read_range":
      return count(r.values, "row", "rows")
    case "googlesheets_append_row":
    case "googlesheets_update_cells":
      return r.status === "refused" ? null : text(r.updatedRange)
    case "http_request": {
      // Which site, the useful part (Ancung, 9 Nov: "it answered" said nothing).
      let host: string | null = null
      try {
        host = typeof a.url === "string" ? new URL(a.url).hostname : null
      } catch {
        host = null
      }
      if (typeof r.status === "number" && r.status >= 400) return host ? `${host} returned an error` : "it returned an error"
      return host
    }
    case "gmail_list_emails":
      return count(r.emails, "email", "emails")
    case "gmail_read_email":
      return text(r.subject)
    case "gmail_organize": {
      // #106: "4 archived", "3 labelled Newsletters", or what failed. A try-out's sample inbox never changes.
      if (r.source === "sample_inbox") return "sample inbox, nothing changed"
      const done = typeof r.done === "number" ? r.done : 0
      const verb = r.action === "label" ? `labelled ${text(r.label) ?? ""}`.trim() : r.action === "label_and_archive" ? `labelled ${text(r.label) ?? ""} and archived` : "archived"
      const failed = Array.isArray(r.failed) && r.failed.length ? `, ${r.failed.length} failed` : ""
      return `${done} ${verb}${failed}`
    }
    case "gmail_create_draft":
      return text(r.to) ? `to ${r.to}` : null
    case "googlecalendar_list_events":
      return count(r.events, "event", "events")
    case "googlecalendar_create_event":
      return text(r.title)
    // #247: how many free slots; the moved event's title.
    case "googlecalendar_find_free_time":
      return count(r.slots, "free slot", "free slots")
    case "googlecalendar_move_event":
      return text(r.title) ?? text(a.title)
    // Notion, Docs and Zoom (#252): what came back or what changed, in a word or two (Ancung, 11 Nov).
    case "notion_query_database":
      return count(r.rows, "row", "rows")
    case "notion_update_row":
      return r.status === "refused" ? null : Array.isArray(r.updated) && r.updated.length ? (r.updated as string[]).join(", ") : null
    case "googledocs_append_text":
      return r.status === "refused" ? null : text(r.title)
    case "zoom_list_meetings":
      return count(r.meetings, "meeting", "meetings")
    case "zoom_create_meeting":
      return text(r.startLocal) ?? text(r.topic)
    case "googlecalendar_create_meeting":
      // Who was invited matters more than the title here: Google emailed them.
      return Array.isArray(r.attendees) && r.attendees.length
        ? `${text(r.title) ?? "Meeting"}, ${r.attendees.length} ${r.attendees.length === 1 ? "guest" : "guests"} invited`
        : text(r.title)
    case "skill":
    case "skill_read": {
      // The skill's name people know ("Daily planner"), not its id ("daily-planner").
      const id = skillIdOf(text(a.name) ?? text(a.skillName))
      return id ? skillCopy(id).title : null
    }
    default:
      return null
  }
}

/**
 * A skill's id from what the model passed: sometimes Mastra's path (`inline/best-price/SKILL.md`)
 * instead of the id (Axel on #227; the engine side is #232).
 */
export function skillIdOf(name: string | null | undefined): string | null {
  if (!name) return null
  const id = name.replace(/^inline\//, "").replace(/\/SKILL\.md$/i, "").split("/").pop() ?? ""
  return id || null
}

/** "8s", "1m 05s": short and plain, for step rows and the summary. */
export function duration(ms: number): string {
  const total = Math.max(1, Math.round(ms / 1000))
  if (total < 60) return `${total}s`
  const m = Math.floor(total / 60)
  return `${m}m ${String(total % 60).padStart(2, "0")}s`
}

/** How long a finished step took, from its own call and result times. */
export function stepDuration(step: ToolStep): string | null {
  if (!step.startedAt || !step.endedAt || step.status === "declined") return null
  const ms = new Date(step.endedAt).getTime() - new Date(step.startedAt).getTime()
  return Number.isFinite(ms) ? duration(ms) : null
}

/**
 * The one line a finished reply's steps fold into (Ancung, 9 Nov, like Claude): how long the Mind
 * worked in all (not only how long it thought), then how many steps it used.
 */
export function summaryLabel(steps: number, workMs: number): string {
  const worked = `Worked for ${duration(workMs)}`
  return steps > 0 ? `${worked}, used ${steps} ${steps === 1 ? "step" : "steps"}` : worked
}
