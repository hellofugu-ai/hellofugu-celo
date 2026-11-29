// The network comes from the backend at runtime (src/lib/chain.ts, GET /v1/chain); nothing chain-specific lives here.

/** The public status page (apps/status, #303): whether HelloFugu and the services it runs on answer. */
export const STATUS_URL = "https://status.hellofugu.xyz"
