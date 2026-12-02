// Runtime configuration, read once from the environment.
function required(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not set (see apps/be/.env.example)`)
  return value
}

// FE_ORIGIN may list several origins, comma-separated. The first is the web app's public origin.
function origins(): string[] {
  const list = (process.env.FE_ORIGIN || 'http://localhost:3000').split(',').map((o) => o.trim()).filter(Boolean)
  if (list.length === 0) throw new Error('FE_ORIGIN has no origin in it')
  return list
}

const feOrigins = origins()

// A whole number >= 0 from the environment, or the default. A bad value stops the backend at start.
function count(name: string, fallback: number): number {
  const raw = process.env[name]
  if (raw === undefined || raw.trim() === '') return fallback
  const n = Number(raw)
  if (!Number.isInteger(n) || n < 0) throw new Error(`${name} must be a whole number, 0 or more`)
  return n
}

function masterKey(): Buffer {
  const key = Buffer.from(required('SECRETS_MASTER_KEY'), 'base64')
  if (key.length !== 32) throw new Error('SECRETS_MASTER_KEY must be 32 bytes, base64 (openssl rand -base64 32)')
  return key
}

export const config = {
  databaseUrl: required('DATABASE_URL'),
  engineUrl: process.env.ENGINE_URL ?? 'http://localhost:4100',
  engineApiKey: required('ENGINE_API_KEY'),
  secretsMasterKey: masterKey(),
  port: Number(process.env.PORT ?? 4000),
  // Origins allowed for CORS with credentials and on state-changing requests (e.g. the public web app plus a
  // local dev FE). `feOrigin`, the first one, is where Composio sends the owner back after connecting an app.
  feOrigins,
  feOrigin: feOrigins[0],
  // SIWE (EIP-4361): the domain the wallet signs for must be the web app's host; the FE uses the challenge's values.
  authDomain: process.env.AUTH_DOMAIN ?? new URL(feOrigins[0]).host,
  authStatement: 'Sign in to HelloFugu',
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  // Web app on Vercel (proxy mode): every API request arrives from Vercel's address, so its proxy (apps/fe/proxy.ts)
  // sends the visitor's IP in X-HelloFugu-Client-IP, with this shared secret. Without the secret the header is ignored.
  proxySecret: (process.env.FE_PROXY_SECRET ?? '').trim(),
  // Judge try-out mode (#43). Off unless DEMO_MODE=true; the shared demo wallet's agent key is optional.
  demoMode: process.env.DEMO_MODE === 'true',
  demo: { runsPerUser: 20, runsPerIpPerHour: 60, signupsPerIpPerHour: 10, paymentsPerUser: 2, mailPerUser: 2, retentionDays: 7 },
  // Run limits for every user, try-out or wallet (a wallet login only needs a free testnet account, so the try-out limits
  // alone do not protect the shared NEAR AI credit): runs per user per hour and per UTC day, runs per UTC day across all
  // users (RUNS_PER_DAY_GLOBAL, 0 turns that one off), and sign-in challenges per IP per hour. Enforced in src/demo.ts.
  // Hackathon phase only: on testnet every run is paid from the team's shared credit. On mainnet owners pay for their own
  // runs from their own credits (pay as you go), and the run limits are replaced by the owner's balance.
  limits: { runsPerUserPerHour: 60, runsPerUserPerDay: 300, runsPerDayGlobal: count('RUNS_PER_DAY_GLOBAL', 3000), challengesPerIpPerHour: 60 },
  // Pay as you go (src/credits.ts): the biller key holds BILLER_ROLE on the Credits contract. Without it runs are not
  // charged (and not gated). Markup is added on top of NEAR AI's price; MIN_RUN_CREDITS is micro-USD (1e6 = $1).
  billerPrivateKey: process.env.BILLER_PRIVATE_KEY ?? '',
  creditMarkupPercent: count('CREDIT_MARKUP_PERCENT', 10),
  minRunCredits: count('MIN_RUN_CREDITS', 2000),
  // Batched settlement on chain: one Credits.charge per account once its pending charges reach this many micro-USD
  // ($0.05) or the oldest is this old; at most settleMaxCredits ($2, the contract's max per charge) in one.
  settleMinCredits: count('SETTLE_MIN_CREDITS', 50_000),
  settleMaxAgeMinutes: count('SETTLE_MAX_AGE_MINUTES', 60),
  settleMaxCredits: count('SETTLE_MAX_CREDITS', 2_000_000),
  creditsRequired: process.env.CREDITS_REQUIRED !== 'false',
  // Free prompts per wallet user before credits are needed (one per run, however many approvals it pauses for).
  freePrompts: count('FREE_PROMPTS', 5),
  // Composio (#13). Without a key the connection routes answer 503 composio_not_configured.
  composioApiKey: process.env.COMPOSIO_API_KEY ?? '',
  composioUrl: process.env.COMPOSIO_URL ?? 'https://backend.composio.dev/api/v3.1',
  // AgentMail (#96): one inbox per Mind that equips the `email-address` skill. Keys by slot: slot 0 is
  // AGENTMAIL_API_KEY; slot 1 (AGENTMAIL_API_KEY_2, a second organization) takes new inboxes once slot 0 is full.
  // Each inbox row stores its slot. Without a key the mail routes answer 503 agentmail_not_configured.
  agentmailUrl: process.env.AGENTMAIL_URL ?? 'https://api.agentmail.to/v0',
  agentmailKeys: [process.env.AGENTMAIL_API_KEY ?? '', process.env.AGENTMAIL_API_KEY_2 ?? ''],
  // The shared try-out inbox (its inbox id, which is its address), on key slot 0. Empty: try-out Minds get no inbox.
  demoInbox: (process.env.DEMO_AGENTMAIL_INBOX ?? '').trim().toLowerCase(),
  mail: { maxRecipients: 5, sendsPerMindPerDay: 20 },
  // x402 seller (src/x402Sell.ts): a live Textile FX price sold per request to Self-verified agents, in USDC.
  // X402_PAY_TO receives the payments (the route answers 503 without it); X402_API_KEY is the Celo facilitator key from
  // x402.celo.org, needed only to settle. X402_FACILITATOR_URL overrides chains.json (tests).
  x402ApiKey: process.env.X402_API_KEY ?? '',
  x402PayTo: (process.env.X402_PAY_TO ?? '').trim(),
  x402FacilitatorUrl: (process.env.X402_FACILITATOR_URL ?? '').replace(/\/$/, ''),
  x402FxQuotePrice: process.env.X402_FX_QUOTE_PRICE ?? '0.01',
  // Telegram (#168). The Bot API base (tests point it at a fake). The webhook base is the public API URL Telegram
  // calls (https://api.hellofugu.xyz); without it, local dev polls getUpdates instead (TELEGRAM_POLLING=true).
  telegramApiUrl: process.env.TELEGRAM_API_URL ?? 'https://api.telegram.org',
  telegramWebhookBase: (process.env.TELEGRAM_WEBHOOK_BASE ?? '').replace(/\/$/, ''),
  telegramPolling: process.env.TELEGRAM_POLLING === 'true',
  nonceTtlMs: 5 * 60 * 1000,
  sessionTtlMs: 7 * 24 * 60 * 60 * 1000,
}
