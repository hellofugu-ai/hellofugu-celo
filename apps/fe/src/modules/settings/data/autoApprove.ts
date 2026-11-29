import type { AutoApprove } from "@/modules/minds/api"

/**
 * Auto-approve rules (#167): the actions an owner can let a Mind do without asking. The ids are the engine's
 * `SWITCHABLE_TOOLS` (engine/src/autoApprove.ts) and the backend's `AUTO_APPROVE_TOOLS`; the engine decides per
 * call. Payments are not a switch: they have their own rule (an amount, and only to addresses the owner lists).
 */
export type ActionRule = { tool: string; label: string; warning?: string }

export const ACTION_RULES: ActionRule[] = [
  { tool: "googlecalendar_create_event", label: "Add an event to your calendar" },
  { tool: "googlecalendar_create_meeting", label: "Schedule a meeting with guests", warning: "Guests get Google's invite in your name right away." },
  { tool: "googlecalendar_move_event", label: "Move an event to a new time", warning: "Guests are not emailed about the change." },
  { tool: "gmail_organize", label: "Archive or label your emails" },
  { tool: "mail_send", label: "Send an email from its own address", warning: "A sent email can't be taken back." },
  { tool: "mail_send_to_owner", label: "Email you" },
  { tool: "googlesheets_append_row", label: "Add a row to a Google Sheet" },
  { tool: "googlesheets_update_cells", label: "Change cells in a Google Sheet", warning: "The old value is replaced; Google Sheets keeps its version history." },
  { tool: "googledocs_create_document", label: "Create a Google Doc" },
  { tool: "googledocs_append_text", label: "Add text to the end of a Google Doc" },
  { tool: "notion_create_page", label: "Add a Notion page" },
  { tool: "notion_add_row", label: "Add a row to a Notion database" },
  { tool: "notion_update_row", label: "Change a row in a Notion database", warning: "The old value is replaced." },
  { tool: "slack_send_message", label: "Post a Slack message", warning: "Everyone in the channel sees it at once." },
  { tool: "zoom_create_meeting", label: "Schedule a Zoom meeting" },
]

export const NO_RULES: AutoApprove = { tools: [], payment: null }

/** The rules the Mind's equipped skills can use: a switch for a tool none of its skills has would do nothing. */
export const rulesFor = (equippedTools: ReadonlySet<string>) => ACTION_RULES.filter((r) => equippedTools.has(r.tool))

/** Same rule as the backend: a decimal amount of a dollar stablecoin, more than 0 and at most 100. */
export const isValidMaxAmount = (v: string) => /^\d{1,3}(\.\d{1,6})?$/.test(v) && /[1-9]/.test(v) && Number(v) <= 100

export const MAX_RECIPIENTS = 20

/** A 0x address (40 hex characters). */
export const isAddress = (v: string) => /^0x[0-9a-fA-F]{40}$/.test(v.trim())

/**
 * The recipients as typed (one per row), cleaned like the backend stores them: trimmed, lowercased, without repeats
 * or empty rows. `error` says what to fix: a row that isn't a 0x address, none at all, or more than 20.
 */
export function checkRecipients(rows: string[]): { recipients: string[]; error: string | null } {
  const filled = rows.map((r) => r.trim()).filter(Boolean)
  const bad = filled.find((r) => !isAddress(r))
  const recipients = [...new Set(filled.map((r) => r.toLowerCase()))]
  if (bad) return { recipients, error: `${bad.length > 14 ? `${bad.slice(0, 12)}…` : bad} is not a 0x address (0x and 40 letters or digits).` }
  if (recipients.length === 0) return { recipients, error: "Add at least one address it may pay without asking." }
  if (recipients.length > MAX_RECIPIENTS) return { recipients, error: `At most ${MAX_RECIPIENTS} addresses.` }
  return { recipients, error: null }
}

/** Rules compared as the backend stores them (tool and recipient order doesn't matter). */
export const sameRules = (a: AutoApprove, b: AutoApprove) =>
  [...a.tools].sort().join() === [...b.tools].sort().join() &&
  (a.payment?.maxAmount ?? null) === (b.payment?.maxAmount ?? null) &&
  [...(a.payment?.recipients ?? [])].map((r) => r.toLowerCase()).sort().join() === [...(b.payment?.recipients ?? [])].map((r) => r.toLowerCase()).sort().join()

/** The payment rule's amount above the session's daily cap for every token is still refused on chain. */
export const overDailyCap = (maxAmount: string, caps: { limit: string }[]) =>
  caps.length > 0 && isValidMaxAmount(maxAmount) && caps.every((c) => Number(maxAmount) > Number(c.limit))
