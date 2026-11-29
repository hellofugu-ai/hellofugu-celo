import { describe, expect, it } from "vitest"
import { approvalDetails, whenText } from "@/modules/runs/data/approvalDetails"
import type { ToolStep } from "@/modules/runs/data/events"
import { stepText } from "@/modules/runs/data/steps"
import { skillLines } from "@/modules/skills/data/skills"

const step = (tool: string, args: unknown, result?: unknown, status: ToolStep["status"] = "awaiting_approval"): ToolStep => ({
  toolCallId: "c1",
  tool,
  status,
  args,
  result,
})

describe("Google Meet (#97)", () => {
  it("writes the meeting time in the owner's words", () => {
    expect(whenText("2026-11-11T14:00:00+07:00", "2026-11-11T15:00:00+07:00", "Asia/Jakarta")).toBe("Wed 11 Nov, 14:00 to 15:00")
    expect(whenText("2026-11-11T23:00:00+07:00", "2026-11-12T01:00:00+07:00", "Asia/Jakarta")).toBe("Wed 11 Nov, 23:00 to Thu 12 Nov, 01:00")
    expect(whenText("not a date", null)).toBeNull()
  })

  it("shows who gets invited and whether there is a Meet link before approving", () => {
    const d = approvalDetails(
      step("googlecalendar_create_meeting", {
        title: "Rapat KKN",
        start: "2026-11-11T14:00:00+07:00",
        end: "2026-11-11T15:00:00+07:00",
        attendees: ["budi@example.com", "sari@example.com"],
        meet: true,
      }),
      "Asia/Jakarta"
    )
    expect(d?.title).toBe('Schedule "Rapat KKN"')
    expect(d?.lines).toEqual([
      { label: "When", value: "Wed 11 Nov, 14:00 to 15:00" },
      { label: "Guests", value: "budi@example.com, sari@example.com" },
      { label: "Video", value: "A Google Meet link" },
    ])
    expect(d?.note).toBe("Adds it to your Google Calendar, and Google emails each guest an invite in your name.")

    const solo = approvalDetails(step("googlecalendar_create_meeting", { title: "Focus", attendees: [], meet: false }))
    expect(solo?.lines).toContainEqual({ label: "Guests", value: "No guests" })
    expect(solo?.lines).toContainEqual({ label: "Video", value: "No video link" })
    expect(solo?.note).toBe("Adds it to your Google Calendar.")
  })

  it("gives events and the Mind's own email a readable card too, and leaves payments alone", () => {
    expect(approvalDetails(step("googlecalendar_create_event", { title: "Gym" }))?.title).toBe('Add "Gym" to your calendar')
    expect(approvalDetails(step("mail_send", { to: ["a@b.co"], subject: "Hi" }))?.lines).toEqual([{ label: "To", value: "a@b.co" }])
    expect(approvalDetails(step("send_payment", { to: "0x1234567890abcdef1234567890abcdef12345678", amount: "1", token: "USDT" }))).toBeNull()
  })

  it("names the step and how many guests were invited", () => {
    expect(stepText(step("googlecalendar_create_meeting", {}, undefined, "running")).label).toBe("Scheduling a meeting...")
    const done = stepText(step("googlecalendar_create_meeting", {}, { title: "Rapat KKN", attendees: ["a@b.co"], meetLink: "https://meet.google.com/x" }, "ok"))
    expect(done).toMatchObject({ label: "Scheduled a meeting", detail: "Rapat KKN, 1 guest invited" })
  })

  it("lists Google Meet on Daily planner, with its real status or the try-out's sample", () => {
    const ctx = { name: "Omaga", limit: null }
    expect(skillLines("daily-planner", { ...ctx, apps: { googlecalendar: "connected" } })).toContainEqual({
      t: "Your Google Meet, not connected",
      tone: "off",
      connect: "googlemeet",
    })
    expect(skillLines("daily-planner", { ...ctx, tryOut: true }).map((l) => l.t)).toContain("A sample Meet link for guests")
  })
})

describe("answer toasts for things that aren't payments", () => {
  const view = (status: ToolStep["status"]) => ({
    tools: [step("googlecalendar_create_meeting", { title: "Rapat KKN" }, { title: "Rapat KKN" }, status)],
  })
  const answer = (action: "approve" | "decline") => ({ runId: "r1", toolCallId: "c1", action, tool: "googlecalendar_create_meeting", args: {} })

  it("names the thing, not the tool's progress words", async () => {
    const { answerOutcome } = await import("@/modules/chat/data/answer")
    const run = (status: ToolStep["status"], streaming = false) => ({ view: view(status) as never, streaming, failed: null })
    expect(answerOutcome(answer("decline"), run("awaiting_approval", true)).title).toBe("Declining the meeting")
    expect(answerOutcome(answer("approve"), run("awaiting_approval", true)).title).toBe("Approving the meeting")
    expect(answerOutcome(answer("approve"), run("ok"))).toMatchObject({ kind: "sent", title: "Scheduled a meeting" })
    expect(answerOutcome(answer("decline"), run("declined"))).toMatchObject({ title: "Declined the meeting", detail: "No changes were made." })
  })
})

describe("Tidying the inbox (#106)", () => {
  const emails = [{ messageId: "a", from: "The Weekly Byte <newsletter@weeklybyte.example>", subject: "Issue 42" }, { messageId: "b", from: "StreamBox", subject: "Your receipt" }]
  it("lists every email on the approval card and says nothing is deleted", () => {
    const d = approvalDetails(step("gmail_organize", { action: "archive", emails }))!
    expect(d.title).toBe("Archive 2 emails")
    expect(d.lines).toEqual([{ label: "1", value: "The Weekly Byte: Issue 42" }, { label: "2", value: "StreamBox: Your receipt" }])
    expect(d.note).toMatch(/Nothing is deleted/)
    expect(approvalDetails(step("gmail_organize", { action: "label", label: "Later", emails: emails.slice(0, 1) }))!.title).toBe('Label 1 email "Later"')
  })
  it("says what was done, and that a sample inbox never changes", () => {
    expect(stepText(step("gmail_organize", {}, { source: "gmail", action: "archive", done: 2, failed: [] }, "ok")).detail).toBe("2 archived")
    expect(stepText(step("gmail_organize", {}, { source: "gmail", action: "label_and_archive", label: "News", done: 1, failed: [{ messageId: "b" }] }, "ok")).detail).toBe("1 labelled News and archived, 1 failed")
    expect(stepText(step("gmail_organize", {}, { source: "sample_inbox", action: "archive", done: 2, failed: [] }, "ok")).detail).toBe("sample inbox, nothing changed")
  })
})

describe("approval cards for the track skills' apps (#211)", () => {
  it("says what goes where for Slack and Sheets", async () => {
    const { approvalDetails } = await import("@/modules/runs/data/approvalDetails")
    const step = (tool: string, args: unknown) => ({ toolCallId: "t", tool, status: "awaiting_approval" as const, args, result: undefined })
    expect(approvalDetails(step("slack_send_message", { channel: "finance", text: "Paid." }))).toMatchObject({ title: "Post to #finance", lines: [{ label: "Message", value: "Paid." }] })
    expect(approvalDetails(step("googlesheets_append_row", { sheet: "Expenses", values: ["Hosting", 50000] }))?.lines[0].value).toBe("Hosting, 50000")
    expect(approvalDetails(step("sell_offer", { title: "Weekly digest", priceNear: "0.5", item: "weekly-digest" }))).toBeNull()
  })
})

describe("approval cards for paying from the wallet on Celo", () => {
  const step = (tool: string, args: unknown) => ({ toolCallId: "t", tool, status: "awaiting_approval" as const, args, result: undefined })

  it("says plainly what will be paid, converted or moved", () => {
    const hire = approvalDetails(step("market_hire", { id: "exa-search", input: { query: "celo" }, maxUsd: "0.05" }))
    expect(hire?.title).toBe("Pay up to 0.05 USD to hire exa-search")
    expect(hire?.lines).toEqual([{ label: "Agent", value: "exa-search" }, { label: "At most", value: "0.05 USD" }, { label: "Request", value: '{"query":"celo"}' }])
    expect(approvalDetails(step("pay_x402", { url: "https://api.example.com/report?x=1", method: "GET", maxAmount: "0.1" }))?.title).toBe("Pay up to 0.10 USD to api.example.com")
    const fx = approvalDetails(step("fx_swap", { sell: "USDT", buy: "IDRX", amount: "10" }))
    expect(fx?.title).toBe("Convert 10.00 USDT to IDRX")
    expect(approvalDetails(step("bridge_send", { token: "USDT", amount: "5", toChain: "base" }))).toMatchObject({
      title: "Move 5.00 USDT to Base",
      lines: [{ label: "Arrives as", value: "USDT" }, { label: "To", value: "Your same wallet on Base" }],
    })
    expect(approvalDetails(step("bridge_send", { token: "USDC", amount: "5", toChain: "arbitrum", toToken: "USDT", recipient: "0x1234567890abcdef1234567890abcdef12345678" }))?.lines).toEqual([
      { label: "Arrives as", value: "USDT" },
      { label: "To", value: "0x1234…5678" },
    ])
    expect(approvalDetails(step("topup_credits", { amount: "5", token: "USDT" }))?.title).toBe("Add 5.00 USDT to your credits")
  })

  it("uses no dot separators, dashes or NEAR words", () => {
    const cards = [
      step("market_hire", { id: "a", input: {}, maxUsd: "1" }),
      step("pay_x402", { url: "https://a.co", maxAmount: "1", body: "{}" }),
      step("fx_swap", { sell: "USDT", buy: "cNGN", amount: "1" }),
      step("bridge_send", { token: "USDT", amount: "1", toChain: "polygon" }),
      step("topup_credits", { amount: "1", token: "USDC" }),
    ].map((s) => JSON.stringify(approvalDetails(s)))
    for (const c of cards) expect(c).not.toMatch(/·|—|–|NEAR|testnet/)
  })
})

describe("Sheets cell change card (#245)", () => {
  it("shows the cells now and the new value", async () => {
    const { approvalDetails } = await import("@/modules/runs/data/approvalDetails")
    const d = approvalDetails({ toolCallId: "c", tool: "googlesheets_update_cells", status: "awaiting_approval", args: { spreadsheetId: "s", range: "Invoices!D3", newValues: [["Paid"]], oldValues: [["Unpaid"]] }, result: undefined })
    expect(d?.title).toBe("Change Invoices!D3 in your Google Sheet")
    expect(d?.lines).toEqual([{ label: "Now", value: "Unpaid" }, { label: "New", value: "Paid" }])
    const blank = approvalDetails({ toolCallId: "c", tool: "googlesheets_update_cells", status: "awaiting_approval", args: { range: "A!B2:C2", newValues: [["x", 2]], oldValues: [["", null]] }, result: undefined })
    expect(blank?.lines[0]).toEqual({ label: "Now", value: "(empty), (empty)" })
  })
})

describe("Docs append card (#247)", () => {
  it("shows the Doc's title, that it goes at the end, and the text", async () => {
    const { approvalDetails } = await import("@/modules/runs/data/approvalDetails")
    const d = approvalDetails({ toolCallId: "c", tool: "googledocs_append_text", status: "awaiting_approval", args: { documentId: "d1", title: "Weekly Notes", text: "Week 46: shipped." }, result: undefined })
    expect(d?.title).toBe('Add to "Weekly Notes"')
    expect(d?.lines).toEqual([{ label: "Where", value: "At the end" }, { label: "Length", value: "17 characters" }, { label: "Text", value: "Week 46: shipped." }])
    expect(d?.note).toMatch(/Nothing already in it changes/)
  })
})

describe("Notion row change card (#247)", () => {
  it("shows each property old and new, in the same words as Telegram", async () => {
    const { approvalDetails } = await import("@/modules/runs/data/approvalDetails")
    const args = { rowId: "r1", rowTitle: "Send invoice", properties: [{ name: "Status", type: "status", oldValue: "In progress", newValue: "Done" }, { name: "Notes", type: "rich_text", oldValue: "", newValue: "sent" }] }
    const d = approvalDetails({ toolCallId: "c", tool: "notion_update_row", status: "awaiting_approval", args, result: undefined })
    expect(d?.title).toBe('Change "Send invoice" in Notion')
    expect(d?.lines).toEqual([{ label: "Status", value: "In progress → Done" }, { label: "Notes", value: "(empty) → sent" }])
    expect(d?.note).toBe("Changes only these properties of this row. The old value is what the Mind read; if the row holds something else when you approve, nothing is changed.")
  })
})

describe("Calendar free time and moving an event (#247)", () => {
  it("the move card shows the old and the new time on the owner's clock, and says nobody is emailed", () => {
    const d = approvalDetails(step("googlecalendar_move_event", {
      eventId: "cc1", title: "Client call", oldStart: "2026-11-12T15:00:00+07:00", oldEnd: "2026-11-12T16:00:00+07:00", newStart: "2026-11-12T16:00:00+07:00", newEnd: "2026-11-12T17:00:00+07:00",
    }), "Asia/Jakarta")
    expect(d?.title).toBe('Move "Client call"')
    expect(d?.lines).toEqual([{ label: "From", value: "Thu 12 Nov, 15:00 to 16:00" }, { label: "To", value: "Thu 12 Nov, 16:00 to 17:00" }])
    expect(d?.note).toMatch(/Nobody is emailed/)
    expect(approvalDetails(step("googlecalendar_move_event", {}))?.lines.map((l) => l.value)).toEqual(["Not read", "Not given"])
  })

  it("step rows say what happened", () => {
    expect(stepText(step("googlecalendar_find_free_time", {}, { slots: [{}, {}] }, "ok"))).toMatchObject({ label: "Looked for free time", detail: "2 free slots" })
    expect(stepText(step("googlecalendar_move_event", { title: "Client call" }, { status: "moved", title: "Client call" }, "ok"))).toMatchObject({ label: "Moved an event", detail: "Client call" })
  })

  it("moving is a switch in Approvals; finding free time is not (it never asks)", async () => {
    const { ACTION_RULES } = await import("@/modules/settings/data/autoApprove")
    expect(ACTION_RULES.some((r) => r.tool === "googlecalendar_move_event")).toBe(true)
    expect(ACTION_RULES.some((r) => r.tool === "googlecalendar_find_free_time")).toBe(false)
  })
})
