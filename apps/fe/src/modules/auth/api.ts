import { api } from "@/lib/api"

// Auth routes, docs/api-contract.md §7 "Auth (SIWE, EIP-4361)".

export type SessionUser = { id: string; address: string; demo?: boolean }

/** What the wallet signs: a SIWE message for this domain, chain and one-time nonce (5 minutes). */
export type Challenge = { nonce: string; domain: string; uri: string; chainId: number; statement: string; version: "1" }

export const authApi = {
  challenge: () => api<Challenge>("/auth/challenge", { method: "POST" }),
  /** Sets the `hf_session` cookie (7 days). 401 `invalid_nonce`, `invalid_message` or `invalid_signature`. */
  login: (body: { message: string; signature: string }) => api<{ user: SessionUser }>("/auth/login", { body }),
  logout: () => api<void>("/auth/logout", { method: "POST" }),
  /**
   * Try-out (#43): a fresh user with no wallet, and the same cookie. 404 when the backend runs
   * without DEMO_MODE, 429 `demo_rate_limited` after 10 per network per hour.
   */
  demo: () => api<{ user: SessionUser }>("/auth/demo", { method: "POST", body: {} }),
  /** The signed-in user, or 401 without a session. */
  me: () => api<{ user: SessionUser }>("/me"),
}
