// Pay as you go on prepaid credits (the OpenRouter model, sc/src/Credits.sol). An owner tops up with a dollar stablecoin
// from their own wallet (or their Mind's Altana wallet) and gets micro-USD credits on chain. Each finished run costs
// what the engine measured (tokens × NEAR AI's live price per model, `costUsd`) plus CREDIT_MARKUP_PERCENT; the backend's
// biller key charges that on chain with a unique ref, so a retry can never charge twice. Charges are settled in batches
// (one Credits.charge per account for many replies, `credit_settlements`), since one charge's gas on Celo mainnet is
// more than a short reply earns; until then they count as pending against the owner's credits. Before a run, the owner
// must have at least MIN_RUN_CREDITS left after pending charges and room under their daily cap (both read on chain).
import { decodeEventLog, keccak256, toHex, getAddress, type Address, type Hex } from 'viem'
import { z } from 'zod'
import { abi, chain, explorerTx, rpc, stablecoin, walletFor } from './chain.ts'
import { config } from './config.ts'
import { newId } from './crypto.ts'
import { query } from './db.ts'
import { HttpError, UPSTREAM_ERROR } from './http.ts'
import { fromUnits } from './wallets.ts'

export const MICRO = 1_000_000

/** Credits are on when the contract is deployed on this chain and the biller key is set. */
export const creditsEnabled = () => !!chain.contracts?.credits && !!config.billerPrivateKey

/** Micro-USD for a run that cost `costUsd` at provider prices: rounded up, plus the markup; a paid call costs at least 1. */
export function priceOf(costUsd: number): number {
  if (!Number.isFinite(costUsd) || costUsd <= 0) return 0
  return Math.max(1, Math.ceil(costUsd * (1 + config.creditMarkupPercent / 100) * MICRO))
}

const usd = (micro: bigint | number | string) => fromUnits(BigInt(micro), 6)

type AccountView = { balance: bigint; dailyCap: bigint; day: bigint; spentToday: bigint }

export async function creditsOf(address: string) {
  if (!chain.contracts) throw new HttpError(503, 'credits_not_deployed')
  const account = getAddress(address)
  const c = chain.contracts.credits
  const [acct, remaining, limits] = await Promise.all([
    rpc().readContract({ address: c, abi: abi.credits, functionName: 'accountOf', args: [account] }) as Promise<AccountView>,
    rpc().readContract({ address: c, abi: abi.credits, functionName: 'remainingToday', args: [account] }) as Promise<readonly [bigint, bigint]>,
    rpc().readContract({ address: c, abi: abi.credits, functionName: 'limits' }) as Promise<readonly [bigint, bigint]>,
  ])
  const [pending] = await query<{ micro: string }>(`select coalesce(sum(amount_micro), 0)::text as micro from credit_charges where account = $1 and status in ('pending', 'failed')`, [account.toLowerCase()])
  return {
    account,
    contract: c,
    balanceUsd: usd(acct.balance),
    balanceMicro: acct.balance.toString(),
    // Charges the backend has queued but not yet sent: shown so the balance the owner sees never overstates what is left.
    pendingUsd: usd(pending.micro),
    dailyCapUsd: usd(remaining[0]),
    ownDailyCap: acct.dailyCap > 0n,
    remainingTodayUsd: usd(remaining[1]),
    maxChargePerCallUsd: usd(limits[1]),
    markupPercent: config.creditMarkupPercent,
    minRunUsd: usd(config.minRunCredits),
    tokens: (chain.contracts.creditTokens ?? []).map((a) => stablecoin(a)).filter(Boolean).map((t) => ({ symbol: t!.symbol, address: t!.address, decimals: t!.decimals })),
  }
}

/** Free prompts the user has left (FREE_PROMPTS minus what they used). */
export async function freePromptsLeft(userId: string): Promise<number> {
  const [r] = await query<{ used: number }>('select free_prompts_used as used from users where id = $1', [userId])
  return Math.max(0, config.freePrompts - (r?.used ?? 0))
}

/**
 * Before a run: allowed while the user has free prompts left; after that they must have credits (read on chain) and
 * room under their daily cap, else 402. Try-out users (only when DEMO_MODE is on) run on the team's credit.
 */
export async function assertCredits(user: { id: string; address: string; demo?: boolean }) {
  if (user.demo) return
  const free = await freePromptsLeft(user.id)
  if (free > 0 || !creditsEnabled() || !config.creditsRequired) return
  const v = await creditsOf(user.address).catch((e: Error) => { throw new HttpError(UPSTREAM_ERROR, 'credits_unreachable', { reason: e.message.slice(0, 80) }) })
  const spendable = BigInt(v.balanceMicro) - BigInt(Math.round(Number(v.pendingUsd) * MICRO))
  if (spendable < BigInt(config.minRunCredits)) throw new HttpError(402, 'insufficient_credits', { balanceUsd: v.balanceUsd, pendingUsd: v.pendingUsd, minRunUsd: v.minRunUsd, freePromptsLeft: 0 })
  if (Number(v.remainingTodayUsd) * MICRO < config.minRunCredits) throw new HttpError(402, 'daily_cap_reached', { dailyCapUsd: v.dailyCapUsd })
}

/** The on-chain ref for one run segment: keccak256("hellofugu:<runId>:<seq>"). */
export const chargeRef = (runId: string, seq: number): Hex => keccak256(toHex(`hellofugu:${runId}:${seq}`))

/**
 * After `run.finished`: the run's first segment uses one of the owner's free prompts while any are left (recorded as
 * a skipped charge, nothing on chain); otherwise the charge for that segment is queued (idempotent per run and seq).
 */
export async function queueCharge(runId: string, seq: number, costUsd: number) {
  const [owner] = await query<{ user_id: string; wallet_address: string; is_demo: boolean }>(
    'select u.id as user_id, u.wallet_address, u.is_demo from runs r join minds m on m.id = r.mind_id join users u on u.id = m.user_id where r.id = $1', [runId])
  if (!owner || owner.is_demo || !owner.wallet_address.startsWith('0x')) return
  const [seen] = await query<{ status: string; error: string | null }>('select status, error from credit_charges where run_id = $1 order by seq limit 1', [runId])
  const freeRun = seen?.error === 'free prompt'
  if (!seen) {
    const took = await query('update users set free_prompts_used = free_prompts_used + 1 where id = $1 and free_prompts_used < $2 returning id', [owner.user_id, config.freePrompts])
    if (took.length) {
      await query(
        `insert into credit_charges (id, user_id, run_id, seq, account, cost_usd, amount_micro, ref, status, error) values ($1, $2, $3, $4, $5, $6, 0, $7, 'skipped', 'free prompt') on conflict (run_id, seq) do nothing`,
        [newId('chg'), owner.user_id, runId, seq, owner.wallet_address, costUsd, chargeRef(runId, seq)])
      return
    }
  }
  // Later segments of a free run (after an approval) stay free.
  if (freeRun) return
  if (!creditsEnabled()) return
  const micro = priceOf(costUsd)
  await query(
    `insert into credit_charges (id, user_id, run_id, seq, account, cost_usd, amount_micro, ref, status) values ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     on conflict (run_id, seq) do nothing`,
    [newId('chg'), owner.user_id, runId, seq, owner.wallet_address, costUsd, micro, chargeRef(runId, seq), micro > 0 ? 'pending' : 'skipped'],
  )
  void processCharges()
}

// One sender at a time, so the biller's nonces never collide.
let running: Promise<void> | null = null
export function processCharges(): Promise<void> {
  running ??= sendPending().finally(() => { running = null })
  return running
}

type Pending = { id: string; amount_micro: string; created_at: Date }

/**
 * Which of an account's pending charges (oldest first) go into one settlement: as many as fit under `max`, but only
 * when their total reaches `min` or the oldest is older than `maxAgeMs`. A single charge over `max` goes alone (the
 * contract then refuses it, and it shows as failed rather than blocking the rest). Pure, for tests.
 */
export function pickBatch(rows: Pending[], opts: { min: number; max: number; maxAgeMs: number; now: number }): Pending[] {
  if (!rows.length) return []
  const picked: Pending[] = []
  let total = 0
  for (const r of rows) {
    const micro = Number(r.amount_micro)
    if (picked.length && total + micro > opts.max) break
    picked.push(r)
    total += micro
    if (total >= opts.max) break
  }
  const old = opts.now - new Date(rows[0].created_at).getTime() >= opts.maxAgeMs
  return total >= opts.min || old || picked.length < rows.length ? picked : []
}

/** The on-chain ref of a settlement: keccak256("hellofugu:settle:<settlementId>"), fixed before the first try. */
export const settlementRef = (id: string): Hex => keccak256(toHex(`hellofugu:settle:${id}`))

/**
 * Groups pending charges into settlements (database only): per account, oldest first, `pickBatch`. Rows get the
 * settlement id in the same statement that creates it, so a retry always resends the same rows with the same ref.
 */
export async function planSettlements(now = Date.now()): Promise<string[]> {
  const accounts = await query<{ account: string }>(`select distinct account from credit_charges where status = 'pending' and settlement_id is null`)
  const made: string[] = []
  for (const { account } of accounts) {
    for (;;) {
      const rows = await query<Pending>(
        `select id, amount_micro::text, created_at from credit_charges where account = $1 and status = 'pending' and settlement_id is null order by created_at, id limit 500`, [account])
      const batch = pickBatch(rows, { min: config.settleMinCredits, max: config.settleMaxCredits, maxAgeMs: config.settleMaxAgeMinutes * 60_000, now })
      if (!batch.length) break
      const id = newId('stl')
      const total = batch.reduce((n, r) => n + BigInt(r.amount_micro), 0n)
      const claimed = await query(
        `with s as (insert into credit_settlements (id, account, amount_micro, ref, status) values ($1, $2, $3, $4, 'pending') returning id)
         update credit_charges set settlement_id = (select id from s), updated_at = now() where id = any($5) and settlement_id is null returning id`,
        [id, account, total.toString(), settlementRef(id), batch.map((r) => r.id)])
      if (claimed.length !== batch.length) {
        // Another process claimed some rows between the read and the write: undo and try again next round.
        await query('update credit_charges set settlement_id = null where settlement_id = $1', [id])
        await query('delete from credit_settlements where id = $1', [id])
        break
      }
      made.push(id)
    }
  }
  return made
}

async function sendPending() {
  if (!creditsEnabled()) return
  await planSettlements()
  const wallet = walletFor(config.billerPrivateKey as Hex)
  const credits = chain.contracts!.credits
  const rows = await query<{ id: string; account: string; amount_micro: string; ref: Hex; attempts: number }>(
    `select id, account, amount_micro, ref, attempts from credit_settlements where status in ('pending', 'failed') and attempts < 5 order by created_at limit 50`)
  for (const r of rows) {
    try {
      // A ref already used on chain means an earlier attempt landed: mark it charged, never charge again.
      const used = await rpc().readContract({ address: credits, abi: abi.credits, functionName: 'refUsed', args: [r.ref] }) as boolean
      let hash: Hex | null = null
      if (!used) {
        hash = await wallet.writeContract({ address: credits, abi: abi.credits, functionName: 'charge', args: [getAddress(r.account), BigInt(r.amount_micro), r.ref] })
        const receipt = await rpc().waitForTransactionReceipt({ hash, timeout: 60_000 })
        if (receipt.status !== 'success') throw new Error('charge reverted')
      }
      await query(`update credit_settlements set status = 'charged', tx_hash = coalesce($2, tx_hash), error = null, attempts = attempts + 1, updated_at = now() where id = $1`, [r.id, hash])
      await query(`update credit_charges set status = 'charged', tx_hash = coalesce($2, tx_hash), error = null, updated_at = now() where settlement_id = $1`, [r.id, hash])
    } catch (e) {
      const message = (e as { shortMessage?: string }).shortMessage ?? (e as Error).message
      await query(`update credit_settlements set status = 'failed', error = $2, attempts = attempts + 1, updated_at = now() where id = $1`, [r.id, message.slice(0, 300)])
      console.log('credit settlement failed', JSON.stringify({ id: r.id, attempt: r.attempts + 1, error: message.slice(0, 120) }))
    }
  }
}

/** Retries failed charges every minute (a busy RPC, a biller out of gas). */
export function startChargeWorker() {
  if (!creditsEnabled()) return
  void processCharges()
  setInterval(() => void processCharges(), 60_000).unref()
}

export const topupSchema = z.object({ txHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/) })

/**
 * Records a top-up the owner just sent (Credits.deposit from their wallet). The backend trusts only the receipt: a
 * successful tx to our contract whose Deposited event credits this owner's address.
 */
export async function recordTopup(user: { id: string; address: string }, txHash: Hex) {
  if (!chain.contracts) throw new HttpError(503, 'credits_not_deployed')
  const receipt = await rpc().waitForTransactionReceipt({ hash: txHash, timeout: 60_000 }).catch(() => null)
  if (!receipt || receipt.status !== 'success') throw new HttpError(400, 'topup_not_confirmed')
  const mine = user.address.toLowerCase()
  for (const log of receipt.logs) {
    if (log.address.toLowerCase() !== chain.contracts.credits.toLowerCase()) continue
    try {
      const ev = decodeEventLog({ abi: abi.credits, data: log.data, topics: log.topics })
      if (ev.eventName !== 'Deposited' && ev.eventName !== 'ExternalCredited') continue
      const a = ev.args as unknown as { account: Address; token: Address; amount: bigint; credits: bigint }
      if (a.account.toLowerCase() !== mine) continue
      const t = stablecoin(a.token)
      await query(
        `insert into credit_topups (id, user_id, account, token, amount_units, credits_micro, source, tx_hash) values ($1, $2, $3, $4, $5, $6, $7, $8) on conflict (tx_hash) do nothing`,
        [newId('top'), user.id, mine, t?.symbol ?? a.token, a.amount.toString(), a.credits.toString(), ev.eventName === 'Deposited' ? 'deposit' : 'x402', txHash.toLowerCase()],
      )
      return { txHash, explorer: explorerTx(txHash), token: t?.symbol ?? a.token, amount: fromUnits(a.amount, t?.decimals ?? 6), creditsUsd: usd(a.credits) }
    } catch { /* another event */ }
  }
  throw new HttpError(400, 'not_a_topup_for_you')
}

/** Recent top-ups and charges for the Credits screen, newest first. */
export async function creditHistory(userId: string, limit = 30) {
  const [topups, charges] = await Promise.all([
    query<{ token: string; amount_units: string; credits_micro: string; source: string; tx_hash: string; created_at: Date }>(
      'select token, amount_units, credits_micro, source, tx_hash, created_at from credit_topups where user_id = $1 order by created_at desc limit $2', [userId, limit]),
    query<{ run_id: string; amount_micro: string; cost_usd: string; status: string; error: string | null; tx_hash: string | null; created_at: Date; mind_id: string | null; model: string | null; usage: unknown }>(
      `select c.run_id, c.amount_micro, c.cost_usd, c.status, c.error, c.tx_hash, c.created_at, r.mind_id, r.model, r.usage
       from credit_charges c left join runs r on r.id = c.run_id where c.user_id = $1 order by c.created_at desc limit $2`, [userId, limit]),
  ])
  return {
    topups: topups.map((t) => ({ token: t.token, amount: fromUnits(t.amount_units, stablecoin(t.token)?.decimals ?? 6), creditsUsd: usd(t.credits_micro), source: t.source, txHash: t.tx_hash, explorer: explorerTx(t.tx_hash), at: t.created_at.toISOString() })),
    charges: charges.map((c) => ({ runId: c.run_id, mindId: c.mind_id, model: c.model, usage: c.usage, providerCostUsd: Number(c.cost_usd), chargedUsd: usd(c.amount_micro), status: c.status, free: c.error === 'free prompt', ...(c.tx_hash ? { txHash: c.tx_hash, explorer: explorerTx(c.tx_hash) } : {}), at: c.created_at.toISOString() })),
  }
}
