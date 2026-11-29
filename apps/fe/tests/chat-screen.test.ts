import { describe, expect, it } from "vitest"
import { ApiError } from "@/lib/api"
import { dayLabel, failureText, mayBeOutage } from "@/modules/chat/data/thread"
import type { ApiWallet } from "@/modules/wallet/api"
import { refusalReasons } from "@/modules/wallet/data/checks"

describe("refusalReasons", () => {
  const wallet = (session: Partial<ApiWallet["session"]> = {}): ApiWallet => ({
    address: "0x1111111111111111111111111111111111111111",
    chainId: 11142220,
    explorer: "https://celo-sepolia.blockscout.com",
    altanaExplorer: null,
    native: { symbol: "CELO", amount: "1" },
    balances: [{ symbol: "USDT", amount: "50" }],
    session: { publicKey: "0xkey", expiresAt: "2099-01-01T00:00:00Z", revoked: false, expired: false, grantTx: null, allowedContracts: [], spendCaps: [{ token: null, symbol: "USDT", limit: "10", period: "day" }], ...session },
  })
  const pay = { to: "0x2222222222222222222222222222222222222222", amount: "25", token: "USDT" }
  it("names the daily cap a payment broke (C1.4)", () => {
    expect(refusalReasons(pay, "limit_exceeded", wallet())).toEqual(["Over your 10.00 USDT a day spend limit"])
    expect(refusalReasons(pay, "limit_exceeded", null)).toEqual(["Over your daily spend limit"])
  })
  it("says why the session did not allow it", () => {
    expect(refusalReasons(pay, "not_allowed", wallet({ revoked: true }))).toEqual(["The session was revoked"])
    expect(refusalReasons(pay, "not_allowed", wallet({ expired: true }))).toEqual(["The session has ended"])
    expect(refusalReasons({ ...pay, token: "USDC" }, "not_allowed", wallet())).toEqual(["The session does not allow USDC"])
    expect(refusalReasons(pay, "not_allowed", null)).toEqual(["The session does not allow this payment"])
  })
})

describe("failureText (C1.6)", () => {
  it("only says the message is saved when the run started", () => {
    expect(failureText("Penny", "engine_stream_interrupted")).toContain("Your message is saved")
    expect(failureText("Penny", new ApiError(503, "engine_error"))).not.toContain("saved")
    expect(failureText("Penny", new ApiError(429, "demo_run_limit"))).toContain("Connect a wallet")
  })
  it("offers a top-up in place for insufficient credits, Credits for the daily cap, and says nothing was charged", async () => {
    const { creditsBlock } = await import("@/modules/chat/data/thread")
    expect(failureText("Penny", new ApiError(402, "insufficient_credits"))).toContain("insufficient credits")
    expect(failureText("Penny", new ApiError(402, "daily_cap_reached"))).toContain("today's credit limit")
    expect(creditsBlock(new ApiError(402, "insufficient_credits"))).toMatchObject({ action: "Top up here", topUp: true })
    expect(creditsBlock(new ApiError(402, "daily_cap_reached"))).toMatchObject({ action: "Open Credits", topUp: false })
    expect(creditsBlock(new ApiError(503, "engine_error"))).toBeNull()
  })
})

describe("dayLabel", () => {
  const now = new Date("2026-11-09T15:00:00")
  it("shows nothing for a chat from today", () => {
    expect(dayLabel("2026-11-09T10:00:00", null, now)).toBeNull()
    expect(dayLabel("2026-11-09T11:00:00", "2026-11-09T10:00:00", now)).toBeNull()
  })
  it("names the day at the top of an older thread and where the day changes", () => {
    expect(dayLabel("2026-11-08T10:00:00", null, now)).toBe("Yesterday")
    expect(dayLabel("2026-11-09T09:00:00", "2026-11-08T10:00:00", now)).toBe("Today")
  })
  it("spells out older days, with the year only when it isn't this one (Ancung, 11 Nov: \"Mon\" read like a code)", () => {
    expect(dayLabel("2026-11-02T10:00:00", null, now)).toBe("Monday, 2 Nov")
    expect(dayLabel("2025-12-30T10:00:00", null, now)).toBe("Tuesday, 30 Dec 2025")
  })
})

describe("no reply", () => {
  it("says the Mind didn't write one", () => {
    expect(failureText("Omaga", "no_reply")).toBe("Omaga thought about it but didn't write a reply. Try asking again.")
  })
})

describe("mayBeOutage (#304)", () => {
  it("links the status page for a 5xx or a run that broke partway, not for the owner's own side", async () => {
    const { ApiError } = await import("@/lib/api")
    expect(mayBeOutage(new ApiError(503, "engine_unavailable", {}))).toBe(true)
    expect(mayBeOutage("engine_stream_interrupted")).toBe(true)
    expect(mayBeOutage(new ApiError(401, "unauthorized", {}))).toBe(false)
    expect(mayBeOutage(new ApiError(429, "demo_run_limit", {}))).toBe(false)
    expect(mayBeOutage("no_reply")).toBe(false)
    expect(mayBeOutage(new TypeError("Failed to fetch"))).toBe(false)
  })
})
