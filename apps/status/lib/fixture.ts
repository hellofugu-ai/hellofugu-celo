// Sample data for working on the page without a backend (STATUS_FIXTURE=1 bun run dev). Services, groups and impact
// lines are the backend's (apps/be/src/status.ts SERVICES); the outages are made up: NEAR AI's embeddings down,
// the x402 facilitator half down, Textile FX slow, everything else answering.
import type { BucketState, Service, Status } from "./status"

const BUCKETS = 48
const HALF_HOUR = 30 * 60 * 1000

function history(now: number, badFrom: number, bad: BucketState): Service["history"] {
  return Array.from({ length: BUCKETS }, (_, i) => ({
    start: new Date(now - (BUCKETS - i) * HALF_HOUR).toISOString(),
    status: i < 4 ? "none" : i >= badFrom ? bad : "operational",
    checks: i < 4 ? 0 : 6,
    bad: i >= badFrom && bad !== "operational" ? (i === badFrom ? 3 : 6) : 0,
    detail: i >= badFrom && bad === "down" ? "No answer in time" : null,
  }))
}

export function fixture(): Status {
  const now = Date.now()
  const at = new Date(now - 90_000).toISOString()
  const ok = (id: string, name: string, group: Service["group"], latencyMs: number, impact: string): Service => ({
    id, name, group, status: "operational", latencyMs, checkedAt: at, detail: null, impact, uptime24h: 100, uptime7d: 99.95, history: history(now, BUCKETS, "operational"),
  })
  const iso = (msAgo: number) => new Date(now - msAgo).toISOString()
  return {
    updatedAt: at,
    overall: "down",
    incidents: [
      { service: "x402-facilitator", name: "x402 facilitator (Celo)", status: "down", start: iso(2 * 3_600_000), end: null, minutes: 120, detail: "Facilitator answered 503" },
      { service: "nearai-embeddings", name: "NEAR AI Cloud: embeddings", status: "down", start: iso(9 * 3_600_000), end: null, minutes: 540, detail: "No answer in 8 s" },
      { service: "textile-fx", name: "Textile FX quotes", status: "degraded", start: iso(30 * 3_600_000), end: iso(29.5 * 3_600_000), minutes: 30, detail: "Answered in 11.2 s" },
    ],
    services: [
      ok("hellofugu-api", "HelloFugu API", "HelloFugu", 42, "The web app, sign-in and every Mind stop working."),
      ok("hellofugu-engine", "HelloFugu engine", "HelloFugu", 18, "Minds cannot reply, run skills or run Autopilot jobs."),
      ok("nearai-chat", "NEAR AI Cloud: chat (private TEE)", "AI", 1450, "Minds cannot reply; nothing is paid or charged without a reply."),
      { ...ok("nearai-embeddings", "NEAR AI Cloud: embeddings", "AI", 0, "Chats and Autopilot run without searching past chats until it answers."), status: "down", latencyMs: null, detail: "No answer in 8 s", uptime24h: 62.5, uptime7d: 94.6, history: history(now, 30, "down") },
      ok("celo-rpc", "Celo RPC", "Celo", 180, "Sign-in, credit balances, top-ups and charges wait until it answers; nothing is charged twice."),
      ok("altana-relay", "Altana wallet relay", "Celo", 260, "Minds cannot pay, swap or top up from their wallet; no payment goes out unchecked."),
      { ...ok("x402-facilitator", "x402 facilitator (Celo)", "Celo", 0, "Pay-per-request purchases (x402) cannot settle; nothing is paid without a settlement."), status: "down", latencyMs: null, detail: "Facilitator answered 503", uptime24h: 91.67, uptime7d: 98.8, history: history(now, 44, "down") },
      { ...ok("textile-fx", "Textile FX quotes", "Partners", 11200, "Local stablecoin conversions (cNGN, IDRX, wBRL…) cannot be quoted or swapped."), status: "degraded", detail: "Answered in 11.2 s", uptime24h: 100, uptime7d: 100 },
      ok("tee-explorer", "TEE Attestation Explorer", "Partners", 640, "Check it in TEE Explorer cannot open a report; replies are still verified."),
    ],
  }
}
