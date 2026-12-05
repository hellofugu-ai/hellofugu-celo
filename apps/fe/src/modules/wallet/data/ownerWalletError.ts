/**
 * Plain words for a failed transaction from the owner's browser wallet (Send from your wallet, Top up). The wallet's
 * codes are read through the whole error chain, since viem wraps them. 5 Dec 2026, Celo Sepolia: MetaMask answered
 * 4100 (this site not allowed for the account or network) without opening, and the app said "You declined it".
 */
export function ownerWalletError(err: unknown, network: string): string {
  const codes: number[] = []
  const texts: string[] = []
  let e: unknown = err
  for (let i = 0; e && i < 8; i++) {
    const o = e as { code?: unknown; message?: unknown; shortMessage?: unknown; cause?: unknown }
    if (typeof o.code === "number") codes.push(o.code)
    if (typeof o.shortMessage === "string") texts.push(o.shortMessage)
    if (typeof o.message === "string") texts.push(o.message)
    e = o.cause
  }
  const all = texts.join("\n")
  if (codes.includes(4100) || /not been authorized|unauthorized/i.test(all)) {
    return `Your wallet has not allowed this site on ${network} for this account. Open the wallet, connect this site to the account and the network, then try again. Nothing was sent.`
  }
  if (codes.includes(4001) || /rejected|denied/i.test(all)) return "You declined it in the wallet. Nothing was sent."
  if (/insufficient funds/i.test(all)) return `The wallet you signed in with does not hold enough for this and its network fee on ${network}. Nothing was sent.`
  return (texts[0] ?? "").split("\n")[0].slice(0, 160)
}
