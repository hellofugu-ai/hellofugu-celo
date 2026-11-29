// Auto-approve rules (#167): the owner chooses which approval tools a Mind may run without asking. The backend stores the
// rules per Mind and sends them with the Mind config; the engine decides per call, before Mastra would pause the run.
// The wallet session stays the last layer: an auto-approved payment is still bound by the owner's on-chain spend cap.
import { z } from 'zod'

// Approval tools a switch can cover. Money tools are not switches: payments only go through the payment rule below,
// and swaps, bridges, top-ups and paid requests always ask.
export const SWITCHABLE_TOOLS = [
  'googlecalendar_create_event', 'googlecalendar_create_meeting', 'googlecalendar_move_event', 'gmail_organize', 'mail_send', 'mail_send_to_owner',
  'googlesheets_append_row', 'googlesheets_update_cells', 'googledocs_create_document', 'googledocs_append_text', 'notion_create_page', 'notion_add_row', 'slack_send_message',
  'zoom_create_meeting',
  'notion_update_row',
] as const

const ADDRESS = /^0x[0-9a-fA-F]{40}$/
const amount = z.string().regex(/^\d{1,9}(\.\d{1,6})?$/).refine((a) => /[1-9]/.test(a), 'must be more than 0')

export const autoApproveSchema = z.object({
  tools: z.array(z.enum(SWITCHABLE_TOOLS)).max(SWITCHABLE_TOOLS.length).default([]),
  // A payment runs without asking only up to maxAmount (in any of the chain's dollar stablecoins), and only to an
  // address the owner listed in the rule. An empty list means no payment runs without asking.
  payment: z.object({
    maxAmount: amount,
    recipients: z.array(z.string().regex(ADDRESS)).max(20).default([]),
  }).optional(),
})
export type AutoApprove = z.infer<typeof autoApproveSchema>

// Exact decimal comparison in 6-decimal units, so 0.1 + rounding never lets 0.1000001 through.
const units = (v: string) => {
  const [whole, frac = ''] = v.split('.')
  return BigInt(whole) * 10n ** 6n + BigInt(frac.padEnd(6, '0').slice(0, 6) || '0')
}

type RuleCtx = { autoApprove?: AutoApprove; demo?: boolean; unattended?: boolean }

// Which rule lets this call run without the owner, or null when it must wait for an approval. Try-outs (and the
// Attack Playground, which the backend marks demo) never skip the approval, whatever the config says.
export function ruleFor(tool: string, args: unknown, ctx: RuleCtx): 'tool' | 'payment' | null {
  const rules = ctx.autoApprove
  if (!rules || ctx.demo) return null
  if (tool === 'send_payment') {
    const { to, amount: a } = (args ?? {}) as { to?: unknown; amount?: unknown }
    const p = rules.payment
    if (!p || typeof to !== 'string' || typeof a !== 'string' || !amount.safeParse(a).success) return null
    return p.recipients.some((r) => r.toLowerCase() === to.toLowerCase()) && units(a) <= units(p.maxAmount) ? 'payment' : null
  }
  return (rules.tools as readonly string[]).includes(tool) ? 'tool' : null
}
