import { api, isApiCode } from "@/lib/api"

// A Mind's wallet (the owner's Altana smart agentic wallet and the session it granted the Mind), its payments and
// approvals, plus the owner's pay-as-you-go credits and each Mind's agent identities: docs/api-contract.md §7.

export type TokenAmount = { symbol: string; address?: string; decimals?: number; amount: string }

export type SpendCap = { token: string | null; symbol: string; limit: string; period: string }

export type ApiWallet = {
  /** The owner's Altana wallet (an EIP-7702 account the owner's passkey controls). */
  address: string
  chainId: number
  explorer: string
  altanaExplorer: string | null
  /** Null when the chain could not be read just now. */
  native: TokenAmount | null
  balances: TokenAmount[] | null
  /** What the Mind may do with it: granted by the owner, enforced on chain. */
  session: {
    publicKey: string
    expiresAt: string
    revoked: boolean
    expired: boolean
    grantTx: string | null
    allowedContracts: { to: string | null; signature: string | null; label: string | null }[]
    spendCaps: SpendCap[]
  }
}

/** What the backend recommends the owner grants (calls only to these contracts, these daily caps). */
export type RecommendedPermissions = {
  chainId: number
  calls: { to: string; label: string }[]
  spend: { token: string; symbol: string; limit: string; period: "day" }[]
  expiryDays: number
}

export type ApiApproval = {
  runId: string
  threadId: string
  toolCallId: string
  tool: string
  args: unknown
  requestedAt: string
}

export type PaymentStatus = "sent" | "failed" | "limit_exceeded" | "not_allowed" | "pending"

/** One attempt to pay from the Mind's wallet (`GET …/wallet/payments`), newest first; x402 purchases included. */
export type ApiPayment = {
  paymentId: string
  to: string
  amount: string
  token: string
  status: PaymentStatus
  txHash?: string
  explorer?: string
  message?: string
  at: string
}

export type ConnectWalletBody = {
  address: string
  sessionPrivateKey: string
  session: unknown
  grantTx?: string
}

export const walletApi = {
  /** The Mind's wallet, or `null` when none is connected yet (404 `no_wallet`). */
  wallet: async (mindId: string) => {
    try {
      return (await api<{ wallet: ApiWallet }>(`/minds/${encodeURIComponent(mindId)}/wallet`)).wallet
    } catch (err) {
      if (isApiCode(err, "no_wallet")) return null
      throw err
    }
  },
  permissions: async (mindId: string, dailyUsd = 10) =>
    (await api<{ permissions: RecommendedPermissions }>(`/minds/${encodeURIComponent(mindId)}/wallet/permissions?dailyUsd=${dailyUsd}`)).permissions,
  /** Stores the session the owner just granted with their passkey (checked on chain by the backend). */
  connect: async (mindId: string, body: ConnectWalletBody) =>
    (await api<{ wallet: ApiWallet }>(`/minds/${encodeURIComponent(mindId)}/wallet`, { body })).wallet,
  /** After the owner revoked the session on chain. */
  revoked: (mindId: string) => api<void>(`/minds/${encodeURIComponent(mindId)}/wallet/revoked`, { method: "POST", body: {} }),
  approvals: async (mindId: string) =>
    (await api<{ approvals: ApiApproval[] }>(`/minds/${encodeURIComponent(mindId)}/approvals`)).approvals,
  payments: async (mindId: string, limit = 20) =>
    (await api<{ payments: ApiPayment[] }>(`/minds/${encodeURIComponent(mindId)}/wallet/payments?limit=${limit}`)).payments,
}

// ---------------------------------------------------------------- credits (pay as you go)

export type ApiCredits = {
  account: string
  contract: string
  balanceUsd: string
  balanceMicro: string
  pendingUsd: string
  dailyCapUsd: string
  ownDailyCap: boolean
  remainingTodayUsd: string
  maxChargePerCallUsd: string
  markupPercent: number
  minRunUsd: string
  tokens: { symbol: string; address: string; decimals: number }[]
}

export type ApiCreditHistory = {
  topups: { token: string; amount: string; creditsUsd: string; source: "deposit" | "x402"; txHash: string; explorer: string; at: string }[]
  charges: { runId: string; mindId: string | null; model: string | null; usage: { inputTokens?: number; outputTokens?: number; totalTokens?: number } | null; providerCostUsd: number; chargedUsd: string; status: "pending" | "charged" | "failed" | "skipped"; free?: boolean; txHash?: string; explorer?: string; at: string }[]
}

export const creditsApi = {
  /** Null for a try-out (it runs on HelloFugu's own credit). */
  get: async () => (await api<{ credits: ApiCredits | null }>("/credits")).credits,
  /** Credits (null when the chain can't be read) and the free prompts left before credits are needed. */
  status: () => api<{ credits: ApiCredits | null; freePromptsLeft: number; freePrompts: number }>("/credits"),
  history: (limit = 30) => api<ApiCreditHistory>(`/credits/history?limit=${limit}`),
  /** After a Credits.deposit lands: the backend reads the receipt and records it. */
  recordTopup: async (txHash: string) =>
    (await api<{ topup: { txHash: string; explorer: string; token: string; amount: string; creditsUsd: string } }>("/credits/topups", { body: { txHash } })).topup,
}

// ---------------------------------------------------------------- agent identities

export type ApiIdentity = {
  chainId: number
  erc8004: { agentId: string; registry: string | null; txHash: string | null; url: string | null } | null
  self: { status: "pending" | "verified" | "failed"; agentId: string | null; agentAddress: string | null; registry: string | null; scanUrl?: string; deepLink?: string; expiresAt?: string; instructions?: string[] } | null
  selfAvailable: boolean
  mockPassport: boolean
}

export const identityApi = {
  get: async (mindId: string) => (await api<{ identity: ApiIdentity }>(`/minds/${encodeURIComponent(mindId)}/identity`)).identity,
  linkErc8004: async (mindId: string, body: { agentId: string; txHash?: string }) =>
    (await api<{ identity: ApiIdentity }>(`/minds/${encodeURIComponent(mindId)}/identity/erc8004`, { body })).identity,
  startSelf: async (mindId: string) =>
    (await api<{ registration: { scanUrl: string; deepLink: string; agentAddress: string; expiresAt: string; instructions: string[]; mockPassport: boolean } }>(`/minds/${encodeURIComponent(mindId)}/identity/self`, { body: {} })).registration,
}
