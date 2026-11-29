-- Celo: a Mind acts from its owner's Altana smart agentic wallet under a session key the owner granted (spend caps per
-- token, a contract allowlist and an expiry, enforced on chain). The backend keeps only the session half: the session
-- key encrypted like secrets (AAD `session:{mindId}`) and the serialized permissions. The owner's passkey never leaves
-- the browser, so the backend can never change the caps or move funds outside them.
create table mind_agent_wallets (
  mind_id text primary key references minds (id) on delete cascade,
  chain_id integer not null,
  address text not null,
  session_public_key text not null,
  session_ciphertext text not null,
  permissions jsonb not null,
  expires_at timestamptz not null,
  grant_tx text,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

-- Payments made from a Mind's Altana wallet: stablecoin transfers and x402 purchases, refusals included. A new table
-- (the old NEAR receipts table stays as it was), so this migration drops and rewrites nothing.
create table agent_payments (
  id text primary key,
  mind_id text not null references minds (id) on delete cascade,
  chain_id integer not null,
  to_account text not null,
  token text not null,
  amount_units numeric(78, 0) not null,
  status text not null check (status in ('pending', 'sent', 'failed', 'limit_exceeded', 'not_allowed')),
  tx_hash text,
  message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index agent_payments_mind on agent_payments (mind_id, created_at desc);

-- Pay as you go: one on-chain Credits.charge per finished run (or run segment), keyed by a unique ref so a retry can
-- never charge twice. `status`: pending (queued), charged (tx confirmed), failed (kept for retry), skipped (zero cost).
create table credit_charges (
  id text primary key,
  user_id text not null references users (id) on delete cascade,
  run_id text not null,
  seq integer not null,
  account text not null,
  cost_usd numeric(20, 10) not null,
  amount_micro bigint not null,
  ref text not null unique,
  status text not null check (status in ('pending', 'charged', 'failed', 'skipped')),
  tx_hash text,
  error text,
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (run_id, seq)
);
create index credit_charges_user on credit_charges (user_id, created_at desc);
create index credit_charges_pending on credit_charges (status) where status in ('pending', 'failed');

-- Top-ups the backend saw land (direct deposits it verified from the tx, and x402 top-ups it credited).
create table credit_topups (
  id text primary key,
  user_id text not null references users (id) on delete cascade,
  account text not null,
  token text not null,
  amount_units numeric(78, 0) not null,
  credits_micro bigint not null,
  source text not null check (source in ('deposit', 'x402')),
  tx_hash text not null unique,
  created_at timestamptz not null default now()
);
create index credit_topups_user on credit_topups (user_id, created_at desc);

-- Each Mind's agent identities, owned by the Mind's owner: the ERC-8004 agent id of its Altana wallet and its
-- Self Agent ID (linked mode: the owner's wallet holds the NFT). The Self agent key is encrypted (AAD `self:{mindId}`).
create table mind_identities (
  mind_id text primary key references minds (id) on delete cascade,
  erc8004_agent_id text,
  erc8004_tx text,
  self_agent_id text,
  self_agent_address text,
  self_key_ciphertext text,
  self_session_token text,
  self_status text check (self_status in ('pending', 'verified', 'failed')),
  updated_at timestamptz not null default now()
);
