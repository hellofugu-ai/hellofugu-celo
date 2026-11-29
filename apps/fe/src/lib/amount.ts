// Token amounts as decimal strings ("1.5"), compared and converted without floats.

const DECIMAL = /^\d+(\.\d+)?$/

/** -1, 0 or 1 like a sort comparator; null when either side isn't a plain decimal. */
export function compareAmount(a: string, b: string): -1 | 0 | 1 | null {
  if (!DECIMAL.test(a.trim()) || !DECIMAL.test(b.trim())) return null
  const parts = (v: string) => {
    const [whole = "", frac = ""] = v.trim().split(".")
    return [whole.replace(/^0+/, ""), frac.padEnd(18, "0").slice(0, 18)] as const
  }
  const [aw, af] = parts(a)
  const [bw, bf] = parts(b)
  if (aw.length !== bw.length) return aw.length > bw.length ? 1 : -1
  if (aw !== bw) return aw > bw ? 1 : -1
  return af === bf ? 0 : af > bf ? 1 : -1
}

/** "1.5" with 6 decimals -> 1500000n. Null for anything that isn't a plain decimal with at most `decimals` places. */
export function toUnits(amount: string, decimals: number): bigint | null {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(amount.trim())
  if (!m || (m[2]?.length ?? 0) > decimals) return null
  return BigInt(m[1]) * BigInt(10) ** BigInt(decimals) + BigInt((m[2] ?? "").padEnd(decimals, "0") || "0")
}

/** Units -> a decimal string without trailing zeros. */
export function fromUnits(units: bigint | string, decimals: number): string {
  const v = BigInt(units)
  const base = BigInt(10) ** BigInt(decimals)
  const frac = (v % base).toString().padStart(decimals, "0").replace(/0+$/, "")
  return frac ? `${v / base}.${frac}` : `${v / base}`
}
