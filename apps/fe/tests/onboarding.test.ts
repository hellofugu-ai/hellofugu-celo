import { describe, expect, it } from "vitest"
import { gettingStartedSteps } from "@/modules/onboarding/components/GettingStarted"

const none = { tryOut: false, chatted: false, credits: false, wallet: false, paid: false, live: false, connected: false, attacked: false }

describe("Getting started", () => {
  it("lists every step for an owner, in order, each checked from its own fact", () => {
    const steps = gettingStartedSteps("m", "Omaga", { ...none, chatted: true, credits: true, paid: true })
    expect(steps.map((s) => s.id)).toEqual(["chat", "credits", "wallet", "pay", "live", "app", "attack"])
    expect(steps.filter((s) => s.done).map((s) => s.id)).toEqual(["chat", "credits", "pay"])
    expect(steps[0].title).toBe("Say hi to Omaga")
    expect(steps.find((s) => s.id === "credits")?.href).toBe("/minds/m/credits")
    expect(steps.find((s) => s.id === "wallet")?.href).toBe("/minds/m/wallet")
    expect(steps.find((s) => s.id === "app")?.href).toBe("/minds/m/connections")
  })

  it("leaves out what a try-out can't do (credits, wallet, payments, apps)", () => {
    expect(gettingStartedSteps("m", "Omaga", { ...none, tryOut: true }).map((s) => s.id)).toEqual(["chat", "live", "attack"])
  })

  it("says nothing about NEAR", () => {
    for (const s of gettingStartedSteps("m", "Omaga", none)) expect(`${s.title} ${s.line}`).not.toMatch(/NEAR|Meteor|testnet/)
  })
})
