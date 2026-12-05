import { describe, expect, it } from "vitest"
import { ownerWalletError } from "@/modules/wallet/data/ownerWalletError"

const wrapped = (inner: object) => Object.assign(new Error("An unknown RPC error occurred."), { cause: inner })

describe("ownerWalletError", () => {
  it("names a site the wallet has not allowed (4100), even wrapped", () => {
    const m = ownerWalletError(wrapped({ code: 4100, message: "The requested account and/or method has not been authorized by the user." }), "Celo Sepolia")
    expect(m).toContain("has not allowed this site on Celo Sepolia")
    expect(m).not.toContain("declined")
  })
  it("says the owner declined (4001)", () => {
    expect(ownerWalletError(wrapped({ code: 4001, message: "User rejected the request." }), "Celo Sepolia")).toBe("You declined it in the wallet. Nothing was sent.")
  })
  it("keeps the first line of anything else", () => {
    expect(ownerWalletError(new Error("execution reverted\nmore"), "Celo")).toBe("execution reverted")
  })
})
