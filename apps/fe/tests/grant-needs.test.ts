import { describe, expect, it } from "vitest"
import { callNeeds, grantNeeds, padded, quoteComplete, shortfalls, ZERO_ADDRESS } from "@/modules/wallet/data/grantNeeds"

const USDC = "0x01C5C0122039549AD1493B8220cABEdD739BC44E"
const usdc = USDC.toLowerCase()
const CHAIN = 11142220

describe("grantNeeds", () => {
  it("sums each line's needs on this chain, CELO and the relay's stablecoin (the 29 Nov grant: 0.378722 CELO and 1.026841 USDC)", () => {
    const quote = {
      lines: [
        // A first grant's registry line: both registrations' CELO, with the relay fee in USDC (needed is only the native part).
        { needed: BigInt("378722000000000000"), fee: BigInt(900000), feeToken: USDC, needs: [{ token: ZERO_ADDRESS, amount: BigInt("378722000000000000"), chainId: CHAIN }, { token: USDC, amount: BigInt(900000), chainId: CHAIN }] },
        { needed: BigInt(0), fee: BigInt(126841), feeToken: USDC, needs: [{ token: USDC, amount: BigInt(126841) }] },
      ],
    }
    const n = grantNeeds(quote, CHAIN)
    expect(n.get(ZERO_ADDRESS)).toBe(BigInt("378722000000000000"))
    expect(n.get(usdc)).toBe(BigInt(1026841))
  })

  it("keeps a stablecoin-fee line's CELO (the bug: such lines were dropped, so the app asked for half the CELO)", () => {
    const n = grantNeeds({ lines: [{ needed: BigInt(189361), fee: BigInt(5000), feeToken: USDC }] }, CHAIN)
    expect(n.get(ZERO_ADDRESS)).toBe(BigInt(189361))
    expect(n.get(usdc)).toBe(BigInt(5000))
  })

  it("ignores amounts needed on another chain, and copes with no quote", () => {
    const n = grantNeeds({ lines: [{ needs: [{ token: ZERO_ADDRESS, amount: BigInt(7), chainId: 42220 }, { token: ZERO_ADDRESS, amount: BigInt(3), chainId: CHAIN }] }] }, CHAIN)
    expect(n.get(ZERO_ADDRESS)).toBe(BigInt(3))
    expect(grantNeeds(undefined, CHAIN).size).toBe(0)
  })

  it("a native fee is in `needed`, not counted twice", () => {
    const n = grantNeeds({ lines: [{ needed: BigInt(10), fee: BigInt(4), feeToken: ZERO_ADDRESS }] }, CHAIN)
    expect(n.get(ZERO_ADDRESS)).toBe(BigInt(10))
    expect(n.size).toBe(1)
  })
})

describe("shortfalls and padded", () => {
  it("what is missing, per token, only where short (0.5 USDC held against 1.026841 needed)", () => {
    const s = shortfalls(new Map([[ZERO_ADDRESS, BigInt(100)], [usdc, BigInt(1026841)]]), new Map([[ZERO_ADDRESS, BigInt(200)], [usdc, BigInt(500000)]]))
    expect(s.get(usdc)).toBe(BigInt(526841))
    expect(s.has(ZERO_ADDRESS)).toBe(false)
  })
  it("pads by 10% and a hundredth of a unit", () => {
    expect(padded(BigInt(526841), 6)).toBe(BigInt(526841 + 52684 + 10000))
  })
})

describe("incomplete quotes", () => {
  // The quote the relay returned on 30 Nov 2026 for wallet 0xDC0e…274a holding 0.218 CELO and 0.5 USDC.
  const incomplete = {
    lines: [{ chainId: CHAIN, kind: "account", feeToken: ZERO_ADDRESS, value: "189361335858151144", needed: "189361335858151144", reason: "Not enough S-CELO for the registration: needs about 0.378722 S-CELO, you have 0.218297 S-CELO. Add S-CELO on Celo Sepolia Testnet." }],
    balances: [{ chainId: CHAIN, token: ZERO_ADDRESS, symbol: "S-CELO", decimals: 18, balance: "218297469443966258" }],
    complete: false,
  }
  it("takes the total from the reason, not the root registration in `needed`", () => {
    expect(grantNeeds(incomplete, CHAIN).get(ZERO_ADDRESS)).toBe(BigInt("378722000000000000"))
    expect(quoteComplete(incomplete)).toBe(false)
  })
  it("a complete quote is complete", () => {
    expect(quoteComplete({ lines: [], complete: true })).toBe(true)
  })
})

describe("callNeeds", () => {
  it("reads a call quote's needs (the ERC-8004 registration quoted on 30 Nov 2026: 0.823438 USDC)", () => {
    const q = { fee: "823438", feeToken: USDC, needs: [{ chainId: CHAIN, token: USDC, amount: "823438", fromRelay: true, symbol: "USDC", decimals: 6 }] }
    expect(callNeeds(q, CHAIN).get(usdc)).toBe(BigInt(823438))
    expect(callNeeds(undefined, CHAIN).size).toBe(0)
  })
})
