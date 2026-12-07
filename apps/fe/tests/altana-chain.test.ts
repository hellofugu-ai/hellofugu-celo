import { describe, expect, it } from "vitest"
import { onChain } from "@/modules/wallet/altana"

// A passkey wallet works only on the chains it was provisioned on (7 Dec 2026: a wallet made on Celo Sepolia was
// offered on Celo mainnet as "Continue with 0x…", and funds sent there were stranded; altana-sdk #191).
describe("onChain: wallets remembered in this browser, for the chain the app runs on", () => {
  const saved = [
    { address: "0xaaaa", chainId: 11142220 },
    { address: "0xbbbb", chainId: 42220 },
    { address: "0xcccc" }, // saved before chain ids were kept: always a testnet wallet
  ]

  it("offers only the wallets made for this chain on mainnet", () => {
    expect(onChain(saved, 42220, false).map((s) => s.address)).toEqual(["0xbbbb"])
  })

  it("offers this testnet's wallets and the older ones without a chain id on a testnet", () => {
    expect(onChain(saved, 11142220, true).map((s) => s.address)).toEqual(["0xaaaa", "0xcccc"])
  })

  it("never offers a wallet made on another chain", () => {
    expect(onChain(saved, 8453, false)).toEqual([])
  })
})
