// What a session grant costs the Mind's wallet, per token, from Altana's grant quote (no dependencies, so the backend's
// live grant check imports it too: apps/be/spikes/02-altana/spike4-fund-grant.ts).

export const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000"

type Need = { token: string; amount: bigint | string; chainId?: number }
type Line = { chainId?: number; needed?: bigint | string; fee?: bigint | string; feeToken?: string; needs?: readonly Need[]; reason?: string }
type Balance = { chainId?: number; token: string; symbol: string; decimals: number }
type Quote = { lines?: Line[]; balances?: Balance[]; complete?: boolean }

/** "0.378722" with `decimals` → base units (no float). */
function units(text: string, decimals: number): bigint {
  const [whole, frac = ""] = text.split(".")
  return BigInt(whole || "0") * BigInt(10) ** BigInt(decimals) + BigInt((frac + "0".repeat(decimals)).slice(0, decimals) || "0")
}

/**
 * Every amount the wallet must hold for the grant, keyed by lowercase token address (the zero address is the native
 * coin): from each line's `needs` on this chain (CELO for the KeyStore registrations, the stablecoin the relay fee is
 * paid in). A line without `needs` falls back to `needed` (native) plus its fee in a non-native `feeToken`.
 * `needed` alone is not enough: it is only the native part, and a line whose fee is in a stablecoin still carries CELO
 * registration value (29 Nov 2026: the app showed 0.189 CELO, the grant asked for 0.379 CELO and 1.03 USDC).
 */
export function grantNeeds(quote: unknown, chainId: number): Map<string, bigint> {
  const q = (quote ?? {}) as Quote
  const lines = (q.lines ?? []).filter((l) => l.chainId === undefined || l.chainId === chainId)
  const out = new Map<string, bigint>()
  const add = (token: string, amount: bigint) => out.set(token.toLowerCase(), (out.get(token.toLowerCase()) ?? BigInt(0)) + amount)
  for (const l of lines) {
    const own = (l.needs ?? []).filter((n) => n.chainId === undefined || n.chainId === chainId)
    if (own.length) for (const n of own) add(n.token, BigInt(n.amount))
    else {
      add(ZERO_ADDRESS, BigInt(l.needed ?? 0))
      if (l.fee !== undefined && l.feeToken && !/^0x0+$/.test(l.feeToken)) add(l.feeToken, BigInt(l.fee))
    }
  }
  // An incomplete quote (the relay's simulation failed because the wallet is short) lists only the root registration in
  // `needed`; the real total is only in the line's `reason`: "needs about 0.378722 S-CELO" (30 Nov 2026, Celo Sepolia:
  // `needed` 0.189361, the grant sent 2 × 0.189361). Take the larger of the two per token.
  for (const l of lines) {
    const m = l.reason?.match(/needs about ([0-9]+(?:\.[0-9]+)?) (\S+?)[,.]?(?:\s|$)/)
    const bal = m && (q.balances ?? []).find((b) => b.symbol === m[2] && (b.chainId === undefined || b.chainId === chainId))
    if (!m || !bal) continue
    const amount = units(m[1], bal.decimals)
    const token = bal.token.toLowerCase()
    if (amount > (out.get(token) ?? BigInt(0))) out.set(token, amount)
  }
  return out
}

/** False when the relay could not price the whole grant yet (the wallet is short, or holds no fee token): the relay fee is then still unknown, so fund what is known and quote again. */
export function quoteComplete(quote: unknown): boolean {
  return (quote as Quote | null | undefined)?.complete !== false
}

/** `amount` plus 10% and one hundredth of a unit, so a fee that moves a little between the quote and the send still fits. */
export function padded(amount: bigint, decimals: number): bigint {
  return amount + amount / BigInt(10) + BigInt(10) ** BigInt(Math.max(0, decimals - 2))
}

/** What is missing per token: need minus held, only where positive. */
export function shortfalls(needs: Map<string, bigint>, held: Map<string, bigint>): Map<string, bigint> {
  const out = new Map<string, bigint>()
  for (const [token, amount] of needs) {
    const have = held.get(token) ?? BigInt(0)
    if (amount > have) out.set(token, amount - have)
  }
  return out
}

/** What a plain call quote (`quoteExecute`) needs per token on this chain, from its `needs`. */
export function callNeeds(quote: unknown, chainId: number): Map<string, bigint> {
  const needs = ((quote as { needs?: Need[] } | null | undefined)?.needs ?? []) as Need[]
  return needs.length ? grantNeeds({ lines: [{ needs }] }, chainId) : new Map()
}
