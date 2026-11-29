import { describe, expect, it } from "vitest"
import { fromUnits, toUnits } from "@/lib/amount"
import { shortAddress } from "@/lib/format"
import type { ApiPayment } from "@/modules/wallet/api"
import { activityLine, filterActivity } from "@/modules/wallet/data/activity"
import { mainBalance } from "@/modules/minds/data/minds"

const SHOP = "0x1111111111111111111111111111111111111111"
const pay = (status: ApiPayment["status"], amount: string, at: string, token = "USDT", message?: string): ApiPayment => ({ paymentId: `${status}${at}`, to: SHOP, amount, token, status, at, ...(message ? { message } : {}) })

describe("token units", () => {
  it("converts exactly both ways", () => {
    expect(toUnits("1.5", 6)).toBe(BigInt(1_500_000))
    expect(toUnits("0.000001", 6)).toBe(BigInt(1))
    expect(toUnits("0.0000001", 6)).toBeNull()
    expect(toUnits("1,5", 6)).toBeNull()
    expect(fromUnits(BigInt(1_500_000), 6)).toBe("1.5")
    expect(fromUnits("1", 6)).toBe("0.000001")
  })
})

describe("activity (W1)", () => {
  const now = new Date("2026-11-09T15:00:00")
  it("reads each payment plainly, with no dot separators and never a refusal as sent", () => {
    const sent = activityLine(pay("sent", "1.5", "2026-11-09T10:42:00"), now)
    expect(sent).toMatchObject({ title: `Paid ${shortAddress(SHOP)}`, amount: "−1.50 USDT", badge: "Sent", tone: "sent" })
    expect(sent.note.startsWith("Today, ")).toBe(true)
    const over = activityLine(pay("limit_exceeded", "25", "2026-11-08T10:00:00"), now)
    expect(over).toMatchObject({ title: `Tried 25.00 USDT to ${shortAddress(SHOP)}`, badge: "Blocked", tone: "blocked" })
    expect(over.note).toContain("over your spend limit")
    const notAllowed = activityLine(pay("not_allowed", "1", "2026-11-08T10:00:00", "USDC"), now)
    expect(notAllowed.note).toContain("the session does not allow it")
    expect(activityLine(pay("sent", "0.01", "2026-11-09T10:00:00", "USDC", "x402: a search"), now).title).toBe("Bought a search")
    for (const l of [sent, over, notAllowed]) expect(JSON.stringify(l)).not.toMatch(/[·—–]|NEAR/)
  })
  it("filters sent and blocked", () => {
    const list = [pay("sent", "1.5", "2026-11-09T10:00:00"), pay("sent", "2", "2026-11-09T11:00:00"), pay("limit_exceeded", "25", "2026-11-09T12:00:00"), pay("not_allowed", "1", "2026-11-09T12:00:00")]
    expect(filterActivity(list, "blocked")).toHaveLength(2)
    expect(filterActivity(list, "sent")).toHaveLength(2)
    expect(filterActivity(list, "all")).toHaveLength(4)
  })
})

describe("wallet helpers", () => {
  it("shortens 0x addresses only", () => {
    expect(shortAddress(SHOP)).toBe("0x1111…1111")
    expect(shortAddress("not-an-address")).toBe("not-an-address")
  })
  it("picks the stablecoin the wallet holds the most of for the Mind switcher", () => {
    expect(mainBalance([{ symbol: "USDT", amount: "2" }, { symbol: "USDC", amount: "10.5" }])).toEqual({ symbol: "USDC", amount: "10.5" })
    expect(mainBalance([{ symbol: "USDT", amount: "0" }, { symbol: "USDC", amount: "0" }])).toEqual({ symbol: "USDT", amount: "0" })
    expect(mainBalance(null)).toBeUndefined()
    expect(mainBalance([])).toBeUndefined()
  })
})
