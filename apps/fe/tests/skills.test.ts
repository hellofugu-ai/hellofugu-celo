import { afterEach, describe, expect, it, vi } from "vitest"
import { connectionsApi } from "@/modules/connections/api"
import { mindsApi } from "@/modules/minds/api"
import { matchesSearch, SKILLS, skillCopy, skillLines } from "@/modules/skills/data/skills"
import { connectionStatus } from "@/modules/connections/hooks/useConnections"

afterEach(() => vi.unstubAllGlobals())

describe("skill words (S1)", () => {
  it("has every skill in plain words, with no dot separators", () => {
    // Which skills exist is checked against engine/skills below.
    expect(Object.keys(SKILLS).length).toBeGreaterThan(30)
    for (const id of Object.keys(SKILLS)) expect(JSON.stringify(skillCopy(id).blurb)).not.toContain("·")
  })
  it("puts the wallet session's daily limit into Payments when there is one", () => {
    expect(SKILLS.payments.canUse({ name: "Omaga", limit: "10 USDT" })[0]).toBe("Your wallet, up to 10 USDT a day")
    expect(SKILLS.payments.canUse({ name: "Omaga", limit: null })[0]).toBe("Your wallet, inside the daily limits you set")
  })
  it("has no NEAR chain words left, only the NEAR AI model provider", () => {
    const text = JSON.stringify(
      Object.keys(SKILLS).map((id) => {
        const c = skillCopy(id)
        const ctx = { name: "Omaga", limit: "10 USDT" }
        return [c.title, c.blurb, c.canUse(ctx), c.cannot, c.ask.why(ctx), c.ask.does(ctx), c.ask.never(ctx), c.ask.note, c.added(ctx), c.removed(ctx)]
      })
    )
    expect(text.replace(/NEAR AI/g, "")).not.toMatch(/\bNEAR\b|\.testnet|yocto|OutLayer|Meteor|NearBlocks|freeze|whitelist/i)
    // The name of the codebase this started from, built from parts so the word itself is never written.
    expect(text.toLowerCase()).not.toContain(["hello", "near"].join(""))
    expect(text).not.toMatch(/[\u2013\u2014]/)
  })
  it("only makes Email helper wait for an app", () => {
    expect(SKILLS["email-triage"].needs).toBe("gmail")
    expect(SKILLS["daily-planner"].needs).toBeUndefined()
  })
  it("gives an unknown skill a plain card", () => {
    expect(skillCopy("web-search").title).toBe("Web search")
  })
  it("searches what people read", () => {
    expect(matchesSearch("email-triage", "gmail")).toBe(false)
    expect(matchesSearch("email-triage", "draft")).toBe(true)
    expect(matchesSearch("payments", "")).toBe(true)
  })
})

describe("connections", () => {
  it("reads one app's status, not connected when missing", () => {
    expect(connectionStatus([{ toolkit: "gmail", status: "connected" }], "gmail")).toBe("connected")
    expect(connectionStatus([], "googlecalendar")).toBe("not_connected")
    expect(connectionStatus(undefined, "gmail")).toBe("not_connected")
  })
})

describe("mindsApi skills calls", () => {
  it("patches the whole skill list and posts a connect", async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url.includes("/connections/") ? Response.json({ redirectUrl: "https://connect.composio.dev/x" }) : Response.json({ mind: { id: "m1", skills: ["payments"] } })
    )
    vi.stubGlobal("fetch", fetchMock)
    await mindsApi.update("m1", { skills: ["payments"] })
    await expect(connectionsApi.connect("gmail")).resolves.toBe("https://connect.composio.dev/x")
    const calls = fetchMock.mock.calls as unknown as [string, RequestInit][]
    expect(calls[0][0]).toBe("/api/v1/minds/m1")
    expect(calls[0][1].method).toBe("PATCH")
    expect(JSON.parse(calls[0][1].body as string)).toEqual({ skills: ["payments"] })
    expect(calls[1][0]).toBe("/api/v1/connections/gmail")
  })
})

describe("skillLines", () => {
  it("says whether an optional app is connected, not 'if you connect it'", () => {
    const off = skillLines("daily-planner", { name: "Omaga", limit: null, apps: {} })
    expect(off).toContainEqual({ t: "Your Google Calendar, not connected", tone: "off", connect: "googlecalendar" })
    const on = skillLines("daily-planner", { name: "Omaga", limit: null, apps: { googlecalendar: "connected" } })
    expect(on).toContainEqual({ t: "Your Google Calendar, connected", tone: "ok" })
  })
  it("keeps can't lines last", () => {
    expect(skillLines("address-check", { name: "Omaga", limit: null }).map((l) => l.tone)).toEqual(["ok", "no"])
  })
})

describe("new skills (9 Nov)", () => {
  it("show every app they work with, connected or not", () => {
    const lines = skillLines("morning-briefing", { name: "Omaga", limit: null, apps: { gmail: "connected" } })
    expect(lines.filter((l) => l.connect).map((l) => l.t)).toEqual(["Your Google Calendar, not connected"])
    expect(lines.some((l) => l.t === "Your Gmail, connected")).toBe(true)
  })
  it("make Subscriptions wait for Gmail", () => {
    expect(SKILLS.subscriptions.needs).toBe("gmail")
  })
})

describe("try-out skill lines", () => {
  it("name the sample inbox and calendar, and never offer to connect", () => {
    const ctx = { name: "Mpruy", limit: "5 USDT", tryOut: true }
    expect(skillLines("email-triage", ctx)[0].t).toBe("A sample inbox for guests: read mail and save drafts")
    const briefing = skillLines("morning-briefing", ctx)
    expect(briefing.some((l) => l.connect)).toBe(false)
    expect(briefing.map((l) => l.t)).toContain("A sample calendar for guests")
  })
})

describe("every engine skill has words on its card (#211)", () => {
  it("knows each skill in engine/skills, except the built-in guide", async () => {
    const { readdirSync } = await import("node:fs")
    const { join } = await import("node:path")
    const { SKILLS } = await import("@/modules/skills/data/skills")
    const ids = readdirSync(join(__dirname, "../../../engine/skills"), { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name !== "hellofugu-guide")
      .map((d) => d.name)
    expect(ids.length).toBeGreaterThan(20)
    expect(ids.filter((id) => !SKILLS[id])).toEqual([])
  })

  it("says what a track skill needs, in plain words", async () => {
    const { skillCopy, skillLines } = await import("@/modules/skills/data/skills")
    expect(skillCopy("split-bill").title).toBe("Split bill")
    expect(skillCopy("docs").needs).toBe("googledocs")
    const lines = skillLines("docs", { name: "Omaga", limit: "2 USDT", apps: { googledrive: "connected" } })
    expect(lines.map((l) => l.t)).toContain("Your Google Drive, connected")
    expect(skillLines("calendar-conflicts", { name: "Omaga", limit: null, tryOut: true }).map((l) => l.t)).toContain("A sample calendar for guests")
  })
})

describe("Celo skills", () => {
  it("knows the new skills and none of the NEAR-only ones", () => {
    for (const id of ["address-check", "session-advisor", "fx-corridors", "bridge", "credits", "paid-requests"]) expect(SKILLS[id]).toBeDefined()
    for (const id of ["near-account", "freeze-advisor", "paid-data", "best-price", "price-watch", "mind-seller"]) expect(SKILLS[id]).toBeUndefined()
    expect(skillCopy("agent-market").title).toBe("Hire an agent")
    expect(SKILLS["paid-requests"].needsWallet).toBe(true)
    expect(SKILLS["address-check"].needsWallet).toBeUndefined()
  })
})

describe("skill groups (Ancung, 11 Nov)", () => {
  it("puts every known skill in exactly one group, in page order", async () => {
    const { SKILLS } = await import("@/modules/skills/data/skills")
    const { CATEGORIES, byCategory, categoryOf } = await import("@/modules/skills/data/categories")
    const placed = CATEGORIES.flatMap((c) => c.skills)
    expect(new Set(placed).size).toBe(placed.length)
    expect(Object.keys(SKILLS).filter((id) => !placed.includes(id))).toEqual([])
    expect(categoryOf("something-new")).toBe("apps")
    const groups = byCategory([{ skillId: "slack" }, { skillId: "split-bill" }, { skillId: "payments" }])
    expect(groups.map((g) => [g.id, g.skills.map((s) => s.skillId)])).toEqual([["money", ["payments", "split-bill"]], ["apps", ["slack"]]])
  })
})

describe("skill pages", () => {
  it("fits nine a page, and never fewer than one page", async () => {
    const { pageCount } = await import("@/components/elements/Pager")
    expect([pageCount(0, 9), pageCount(9, 9), pageCount(10, 9), pageCount(32, 9)]).toEqual([1, 1, 2, 4])
  })
})
