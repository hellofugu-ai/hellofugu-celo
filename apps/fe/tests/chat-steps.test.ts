import { describe, expect, it } from "vitest"
import { foldRun, type RunEvent, type ToolStep } from "@/modules/runs/data/events"
import { stepDuration, stepText, summaryLabel } from "@/modules/runs/data/steps"
import { lines } from "@/modules/runs/components/ReplySteps"
import { closeOpenMarks } from "@/modules/runs/components/ReplyText"

const step = (tool: string, status: ToolStep["status"], result?: unknown, args?: unknown): ToolStep => ({ toolCallId: "c", tool, status, args, result })

describe("stepText", () => {
  it("says what it is doing, then what it did with a short result", () => {
    expect(stepText(step("get_balance", "running"))).toEqual({ label: "Checking the balance...", detail: null, tone: "doing" })
    expect(stepText(step("get_balance", "ok", { address: "a", balanceNear: "4.791" }))).toEqual({ label: "Checked the balance", detail: "4.79 NEAR", tone: "done" })
    expect(stepText(step("gmail_list_emails", "ok", { emails: [{}, {}] })).detail).toBe("2 emails")
    expect(stepText(step("http_request", "ok", { status: 200 }, { url: "https://httpbin.org/headers" })).detail).toBe("httpbin.org")
    expect(stepText(step("http_request", "ok", { status: 404 }, { url: "https://httpbin.org/nope" })).detail).toBe("httpbin.org returned an error")
  })
  it("says when a step didn't work, and never uses a dot separator", () => {
    expect(stepText(step("get_balance", "error"))).toMatchObject({ detail: "failed", tone: "failed" })
    expect(stepText(step("something_new", "ok")).label).toBe("Used a tool")
    for (const s of ["running", "ok", "error", "declined"] as const) expect(JSON.stringify(stepText(step("get_balance", s)))).not.toContain("·")
  })
})

describe("Paid data steps (#150)", () => {
  it("say a price was asked, then that the report was bought", () => {
    expect(stepText(step("buy_data", "running"))).toMatchObject({ label: "Buying a report..." })
    expect(stepText(step("buy_data", "ok", { status: "payment_required", priceNear: "0.001" }))).toEqual({ label: "Asked for a report", detail: "price 0.001 NEAR", tone: "done" })
    expect(stepText(step("buy_data", "ok", { status: "paid" })).detail).toBe("bought, report received")
    expect(stepText(step("buy_data", "ok", { status: "refused" })).detail).toBe("not sold")
  })
})

describe("lines (step details, no code font)", () => {
  it("turns fields into readable lines and cuts long values", () => {
    expect(lines({ balanceNear: "4.79", to_account: "x.testnet" })).toEqual([
      ["Balance NEAR", "4.79"],
      ["To account", "x.testnet"],
    ])
    expect(lines({ emails: [{}, {}, {}] })).toEqual([["Emails", "3 items"]])
    expect(lines({ attendees: ["budi@example.com"] })).toEqual([["Attendees", "budi@example.com"]])
    expect(lines("x".repeat(300))[0][1]).toHaveLength(283)
  })
})

describe("thought parts", () => {
  it("keeps a stretch of reasoning with when it started and last wrote", () => {
    let seq = 0
    const ev = (type: string, ts: string, extra: Partial<RunEvent> = {}): RunEvent => ({ v: 1, type, runId: "r", mindId: "m", seq: seq++, ts, ...extra })
    const v = foldRun([
      ev("reasoning.delta", "2026-11-09T10:00:00Z", { text: "Check " }),
      ev("reasoning.delta", "2026-11-09T10:00:04Z", { text: "balance" }),
      ev("tool.called", "2026-11-09T10:00:05Z", { toolCallId: "c1", tool: "get_balance" }),
    ])
    expect(v.parts[0]).toEqual({ kind: "thought", text: "Check balance", from: "2026-11-09T10:00:00Z", to: "2026-11-09T10:00:04Z" })
    expect(v.parts[1]).toEqual({ kind: "tool", toolCallId: "c1" })
  })
})

describe("closeOpenMarks (Markdown while streaming)", () => {
  it("closes a bold or code mark that hasn't arrived yet", () => {
    expect(closeOpenMarks("Kirim **0.1 NEAR ke `ancung")).toBe("Kirim **0.1 NEAR ke `ancung`**")
    expect(closeOpenMarks("Kirim **0.1 NE")).toBe("Kirim **0.1 NE**")
    expect(closeOpenMarks("**done** and `x`")).toBe("**done** and `x`")
    expect(closeOpenMarks("```\ncode")).toBe("```\ncode")
  })
})

describe("skill steps", () => {
  it("name the skill as people know it", () => {
    expect(stepText({ toolCallId: "c", tool: "skill", status: "ok", args: { name: "daily-planner" }, result: {} }).detail).toBe("Daily planner")
  })
})

describe("summaryLabel (folded steps)", () => {
  it("says how long the Mind worked in all, then the steps, with no dot separators", () => {
    expect(summaryLabel(4, 20_000)).toBe("Worked for 20s, used 4 steps")
    expect(summaryLabel(1, 400)).toBe("Worked for 1s, used 1 step")
    expect(summaryLabel(0, 65_000)).toBe("Worked for 1m 05s")
  })
})

describe("time worked", () => {
  let seq = 0
  const ev = (type: string, ts: string, extra: Partial<RunEvent> = {}): RunEvent => ({ v: 1, type, runId: "r", mindId: "m", seq: seq++, ts: `2026-11-09T10:${ts}Z`, ...extra })
  it("spans the run and gives each tool its own time", () => {
    seq = 0
    const v = foldRun([
      ev("run.started", "00:00"),
      ev("tool.called", "00:02", { toolCallId: "c1", tool: "googlecalendar_list_events" }),
      ev("tool.result", "00:08", { toolCallId: "c1", tool: "googlecalendar_list_events", status: "ok", result: { events: [] } }),
      ev("text.delta", "00:15", { text: "Hi" }),
      ev("run.finished", "00:20"),
    ])
    expect(v.workMs).toBe(20_000)
    expect(stepDuration(v.tools[0])).toBe("6s")
  })
  it("leaves out the wait for the owner's approval", () => {
    seq = 0
    const v = foldRun([
      ev("run.started", "00:00"),
      ev("tool.approval_required", "00:04", { toolCallId: "c1", tool: "send_payment" }),
      ev("run.finished", "00:05"),
      // The owner answered three minutes later.
      ev("step.started", "03:05"),
      ev("tool.result", "03:07", { toolCallId: "c1", tool: "send_payment", status: "ok", result: { status: "sent" } }),
      ev("run.finished", "03:10"),
    ])
    expect(v.workMs).toBe(10_000)
  })
})

describe("step words for the track skills (#211)", () => {
  it("names a quote, a split and a transfer check by what they found", async () => {
    const { stepText } = await import("@/modules/runs/data/steps")
    const done = (tool: string, result: unknown) => stepText({ toolCallId: "t", tool, status: "ok", args: {}, result })
    expect(done("get_quotes", { quotes: [{ priceNear: "1" }, { priceNear: "0.8" }], cheapestOnYourList: { priceNear: "0.8" } })).toMatchObject({ label: "Compared prices", detail: "2 sellers, best 0.8 NEAR" })
    expect(done("split_amount", { shares: [{}, {}, {}] })).toMatchObject({ label: "Worked out the shares", detail: "3 shares" })
    expect(done("near_check_transfer", { status: "succeeded", coversAmount: true }).detail).toBe("Paid in full")
    // A cross-chain preview (#273) says what would arrive where, short enough for a phone's line.
    const quote = { status: "quote_only", to: { chain: "base", token: "USDC", amount: "9.97", recipient: "0xabc", minAmount: "9.87" }, proof: { signedBy1Click: true } }
    expect(done("crosschain_quote", quote)).toMatchObject({ label: "Got a cross-chain quote", detail: "9.97 USDC on Base" })
    // 1Click's chain ids become names, unknown ones stay as they are, and the amount is cut to two decimals (Axel, #282).
    expect(done("crosschain_quote", { ...quote, to: { ...quote.to, chain: "arb", amount: "49.984601" } }).detail).toBe("49.98 USDC on Arbitrum")
    expect(done("crosschain_quote", { ...quote, to: { ...quote.to, chain: "bsc", amount: "12" } }).detail).toBe("12 USDC on BNB Chain")
    expect(done("crosschain_quote", { ...quote, to: { ...quote.to, chain: "zksync" } }).detail).toBe("9.97 USDC on zksync")
    const { shortAmount } = await import("@/modules/runs/data/steps")
    expect(shortAmount("49.984601")).toBe("49.98")
    expect(shortAmount("10.000000")).toBe("10")
    expect(shortAmount("0.004512")).toBe("0.0045")
    expect(shortAmount("0.000000")).toBe("0")
  })

  it("says what a haggle, an Agent Market search or quote, and a contract lookup came to", async () => {
    const { stepText } = await import("@/modules/runs/data/steps")
    const done = (tool: string, result: unknown) => stepText({ toolCallId: "t", tool, status: "ok", args: {}, result })
    expect(done("make_offer", { status: "accepted", priceNear: "0.0008", next: "buy_at_price" })).toMatchObject({ label: "Made an offer", detail: "Accepted at 0.0008 NEAR" })
    expect(done("make_offer", { status: "countered", priceNear: "0.0009", next: "buy_at_price" }).detail).toBe("Countered at 0.0009 NEAR")
    expect(done("make_offer", { status: "countered", priceNear: "0.0012", next: "walk_away" }).detail).toBe("Countered at 0.0012 NEAR, over budget")
    expect(done("market_search", { query: "research", agents: [{}, {}, {}] })).toMatchObject({ label: "Searched the Agent Market", detail: "3 agents" })
    expect(done("market_quote", { status: "quoted", price: { usdc: "15", network: "near:mainnet", payTo: "x" } })).toMatchObject({ label: "Got an agent's price", detail: "15 USDC, not paid" })
    expect(done("market_quote", { status: "unavailable" }).detail).toBe("No price right now")
    expect(done("near_view_account", { accountId: "hellofugu-registry.testnet", isContract: true }).detail).toBe("hellofugu-registry.testnet, a contract")
    expect(done("near_view_account", { accountId: "lin1er.testnet", isContract: false }).detail).toBe("lin1er.testnet")
  })
})

describe("streamed replies show whole words (11 Nov)", () => {
  it("stops a reveal at the end of the word it reached", async () => {
    const { wordEnd } = await import("@/modules/runs/components/ReplyText")
    const text = "Halo Ancung, ini rencananya."
    expect(wordEnd(text, 2)).toBe(4)
    expect(wordEnd(text, 4)).toBe(4)
    expect(wordEnd(text, 20)).toBe(text.length)
    expect(wordEnd(text, 99)).toBe(text.length)
  })
})

describe("streamed replies play at the pace the text arrives (12 Nov)", () => {
  // The hosted demo's rhythm: about 25 characters every 0.5 s.
  const bursts = [
    { t: 0, len: 0 },
    { t: 500, len: 25 },
    { t: 1000, len: 50 },
    { t: 1500, len: 75 },
  ]

  it("spreads each burst evenly up to the next one instead of showing it at once", async () => {
    const { playoutLength } = await import("@/modules/runs/components/ReplyText")
    expect(playoutLength(bursts, 250)).toBeCloseTo(12.5)
    expect(playoutLength(bursts, 750)).toBeCloseTo(37.5)
    expect(playoutLength(bursts, 1500)).toBe(75)
    // Past the last burst it holds there until more arrives.
    expect(playoutLength(bursts, 4000)).toBe(75)
    expect(playoutLength(bursts, -10)).toBe(0)
  })

  it("waits a little longer than the usual gap, within bounds, ignoring a pause for a tool", async () => {
    const { playoutDelay } = await import("@/modules/runs/components/ReplyText")
    expect(playoutDelay(bursts)).toBeCloseTo(550)
    expect(playoutDelay([...bursts, { t: 6000, len: 100 }])).toBeCloseTo(550)
    expect(playoutDelay([{ t: 0, len: 0 }, { t: 20, len: 30 }, { t: 40, len: 60 }])).toBe(120)
    expect(playoutDelay([{ t: 0, len: 0 }, { t: 1200, len: 30 }])).toBe(700)
  })
})

describe("splitBlocks (streaming renders block by block)", () => {
  it("cuts at blank lines, never inside a code fence", async () => {
    const { splitBlocks } = await import("@/modules/runs/components/ReplyText")
    expect(splitBlocks("Hi.\n\n- one\n- two\n\nDone.")).toEqual(["Hi.", "- one\n- two", "Done."])
    expect(splitBlocks("Code:\n\n```ts\nconst a = 1\n\nconst b = 2\n```\n\nAfter.")).toEqual(["Code:", "```ts\nconst a = 1\n\nconst b = 2\n```", "After."])
    // A half-streamed fence stays one block, and joining the blocks gives the text back.
    const text = "A\n\n```\nx\n\ny"
    expect(splitBlocks(text)).toEqual(["A", "```\nx\n\ny"])
    expect(splitBlocks("One line")).toEqual(["One line"])
  })
})

describe("the verified badge's proof (#19)", () => {
  it("keeps the model and the checked step ids from run.verified", async () => {
    const { foldRun } = await import("@/modules/runs/data/events")
    const base = { v: 1 as const, runId: "r", mindId: "m", ts: "2026-11-11T00:00:00Z" }
    const view = foldRun([
      { ...base, seq: 1, type: "run.started" },
      { ...base, seq: 2, type: "run.finished" },
      { ...base, seq: 3, type: "run.verified", model: "zai-org/GLM-4.6", verification: { status: "verified", level: "gateway_tee", completionIds: ["chatcmpl-1", "chatcmpl-2"] } },
    ])
    expect(view.verified).toBe("gateway_tee")
    expect(view.proof).toEqual({ model: "zai-org/GLM-4.6", completionIds: ["chatcmpl-1", "chatcmpl-2"] })
    // No badge, no proof.
    const none = foldRun([{ ...base, seq: 1, type: "run.verified", verification: { status: "not_applicable" } }])
    expect(none.verified).toBeNull()
    expect(none.proof).toBeUndefined()
  })
})
