-- Pay as you go settles in batches: each reply's charge is still recorded (and counted as pending against the
-- owner's credits at once), but the chain sees one Credits.charge per account for many replies, once their total
-- reaches SETTLE_MIN_CREDITS or the oldest is SETTLE_MAX_AGE_MINUTES old. One charge on Celo mainnet costs about
-- 141k gas, more than a short reply is billed, so charging each reply alone would cost more than it earns.
create table credit_settlements (
  id text primary key,
  account text not null,
  amount_micro bigint not null check (amount_micro > 0),
  ref text not null unique,
  status text not null check (status in ('pending', 'charged', 'failed')),
  tx_hash text,
  error text,
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index credit_settlements_open on credit_settlements (status) where status in ('pending', 'failed');
alter table credit_charges add column settlement_id text references credit_settlements (id);
create index credit_charges_settlement on credit_charges (settlement_id);
