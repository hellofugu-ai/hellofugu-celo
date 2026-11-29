import { describe, expect, it } from "vitest"
import { ACTION_RULES, checkRecipients, isValidMaxAmount, overDailyCap, rulesFor, sameRules } from "@/modules/settings/data/autoApprove"
import { foldRun, type RunEvent } from "@/modules/runs/data/events"

const ev = (seq: number, type: string, extra: Partial<RunEvent> = {}): RunEvent => ({ v: 1, type, runId: "r1", mindId: "m1", seq, ts: new Date(1_700_000_000_000 + seq * 1000).toISOString(), ...extra })

describe("auto-approve rules (#167)", () => {
  it("offers a switch only for actions the Mind's skills have", () => {
    expect(rulesFor(new Set(["googlecalendar_create_event", "get_time"])).map((r) => r.tool)).toEqual(["googlecalendar_create_event"])
    expect(rulesFor(new Set())).toEqual([])
    expect(ACTION_RULES.some((r) => r.tool === "send_payment")).toBe(false)
  })

  it("checks the payment amount like the backend", () => {
    expect(isValidMaxAmount("0.1")).toBe(true)
    expect(isValidMaxAmount("100")).toBe(true)
    expect(isValidMaxAmount("1.123456")).toBe(true)
    expect(isValidMaxAmount("1.1234567")).toBe(false)
    expect(isValidMaxAmount("0")).toBe(false)
    expect(isValidMaxAmount("101")).toBe(false)
    expect(isValidMaxAmount("abc")).toBe(false)
    expect(overDailyCap("15", [{ limit: "10" }])).toBe(true)
    expect(overDailyCap("10", [{ limit: "10" }])).toBe(false)
    expect(overDailyCap("15", [{ limit: "10" }, { limit: "20" }])).toBe(false)
    expect(overDailyCap("15", [])).toBe(false)
  })

  it("takes 1 to 20 0x recipients, cleaned like the backend stores them", () => {
    const a = "0xAbC0000000000000000000000000000000000001"
    expect(checkRecipients([a, "", a.toLowerCase(), " "])).toEqual({ recipients: [a.toLowerCase()], error: null })
    expect(checkRecipients([]).error).toContain("at least one")
    expect(checkRecipients(["alice.testnet"]).error).toContain("is not a 0x address")
    const many = Array.from({ length: 21 }, (_, i) => `0x${String(i).padStart(40, "0")}`)
    expect(checkRecipients(many).error).toBe("At most 20 addresses.")
  })

  it("compares rules without caring about order", () => {
    expect(sameRules({ tools: ["a", "b"], payment: null }, { tools: ["b", "a"], payment: null })).toBe(true)
    const a = "0x1111111111111111111111111111111111111111"
    const b = "0x2222222222222222222222222222222222222222"
    expect(sameRules({ tools: [], payment: { maxAmount: "5", recipients: [a] } }, { tools: [], payment: null })).toBe(false)
    expect(sameRules({ tools: [], payment: { maxAmount: "5", recipients: [a, b] } }, { tools: [], payment: { maxAmount: "5", recipients: [b, a.toUpperCase().replace("0X", "0x")] } })).toBe(true)
    expect(sameRules({ tools: [], payment: { maxAmount: "5", recipients: [a] } }, { tools: [], payment: { maxAmount: "5", recipients: [b] } })).toBe(false)
  })

  it("a tool the owner's rule approved is marked, and never waits for an answer", () => {
    const view = foldRun([
      ev(0, "run.started"),
      ev(1, "tool.called", { toolCallId: "c1", tool: "send_payment", args: { to: "0x1111111111111111111111111111111111111111", amount: "0.01", token: "USDT" }, approvedBy: "rule" }),
      ev(2, "tool.result", { toolCallId: "c1", tool: "send_payment", result: { paymentId: "p1", status: "sent", to: "0x1111111111111111111111111111111111111111", amount: "0.01", token: "USDT", txHash: "T" }, status: "ok" }),
      ev(3, "run.finished"),
    ])
    expect(view.tools[0]).toMatchObject({ toolCallId: "c1", status: "ok", approvedByRule: true })
    expect(view.status).toBe("finished")
    const plain = foldRun([ev(0, "run.started"), ev(1, "tool.called", { toolCallId: "c2", tool: "get_time", args: {} })])
    expect(plain.tools[0].approvedByRule).toBeUndefined()
  })
})

describe("results that are failures", () => {
  it("a validation error or a refused change is an error step, not done", () => {
    const view = foldRun([
      ev(0, "run.started"),
      ev(1, "tool.called", { toolCallId: "a", tool: "googlesheets_update_cells", args: {} }),
      ev(2, "tool.result", { toolCallId: "a", tool: "googlesheets_update_cells", result: { error: true, message: "Tool input validation failed" }, status: "ok" }),
      ev(3, "tool.called", { toolCallId: "b", tool: "googlesheets_update_cells", args: {} }),
      ev(4, "tool.result", { toolCallId: "b", tool: "googlesheets_update_cells", result: { status: "refused", message: "not changed" }, status: "ok" }),
      ev(5, "tool.called", { toolCallId: "c", tool: "googlesheets_update_cells", args: {} }),
      ev(6, "tool.result", { toolCallId: "c", tool: "googlesheets_update_cells", result: { status: "updated" }, status: "ok" }),
    ])
    expect(view.tools.map((t) => t.status)).toEqual(["error", "error", "ok"])
    expect(view.tools[0].error).toBe("Tool input validation failed")
  })
})
