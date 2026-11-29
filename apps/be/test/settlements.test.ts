// Batched settlement of pay-as-you-go charges: which pending charges go into one Credits.charge, and that planning
// claims each charge exactly once with a fixed ref. Its own file: it changes config.settle* (the suites in
// api.test.ts run in parallel against config).
import assert from 'node:assert/strict'
import { after, describe, test } from 'node:test'
import { randomBytes } from 'node:crypto'

// CI has no .env: give config what it requires before it is imported (as api.test.ts does).
process.env.DATABASE_URL ??= 'postgresql://hellofugu:hellofugu-dev-only@localhost:55432/hellofugu'
process.env.SECRETS_MASTER_KEY ??= randomBytes(32).toString('base64')
process.env.ENGINE_API_KEY ??= 'test-engine-key'

const { config } = await import('../src/config.ts')
const { pool, query, migrate } = await import('../src/db.ts')
const { pickBatch, planSettlements, settlementRef } = await import('../src/credits.ts')
const { newId, randomToken } = await import('../src/crypto.ts')

after(() => pool.end())

const T0 = Date.parse('2026-11-29T10:00:00Z')
const row = (micro: number, minutesAgo = 0, id = newId('chg')) => ({ id, amount_micro: String(micro), created_at: new Date(T0 - minutesAgo * 60_000) })
const opts = { min: 50_000, max: 2_000_000, maxAgeMs: 60 * 60_000, now: T0 }

describe('pickBatch', () => {
  test('waits while the total is under the minimum and the oldest is young', () => {
    assert.deepEqual(pickBatch([row(620), row(700)], opts), [])
    assert.deepEqual(pickBatch([], opts), [])
  })
  test('settles everything once the total reaches the minimum', () => {
    const rows = [row(30_000), row(20_000), row(5)]
    assert.equal(pickBatch(rows, opts).length, 3)
  })
  test('settles small charges once the oldest is old enough', () => {
    const rows = [row(620, 61), row(700, 1)]
    assert.equal(pickBatch(rows, opts).length, 2)
  })
  test('never puts more than the maximum in one; the rest waits for the next batch', () => {
    const rows = [row(1_500_000), row(400_000), row(200_000), row(10)]
    assert.deepEqual(pickBatch(rows, opts).map((r) => r.amount_micro), ['1500000', '400000'])
  })
  test('a single charge over the maximum goes alone, so it fails by itself instead of blocking the rest', () => {
    const rows = [row(3_000_000), row(10)]
    assert.deepEqual(pickBatch(rows, opts).map((r) => r.amount_micro), ['3000000'])
  })
})

describe('planSettlements (Postgres)', () => {
  test('one settlement per account with the sum and a fixed ref; young small charges wait; each charge is claimed once', async () => {
    await migrate()
    const saved = { min: config.settleMinCredits, max: config.settleMaxCredits, age: config.settleMaxAgeMinutes }
    Object.assign(config, { settleMinCredits: 50_000, settleMaxCredits: 2_000_000, settleMaxAgeMinutes: 60 })
    const users: string[] = []
    try {
      const account = async () => {
        const id = newId('usr')
        const address = `0x${randomToken().replace(/[^0-9a-f]/g, '0').slice(0, 40).padEnd(40, '0')}`
        await query('insert into users (id, wallet_address) values ($1, $2)', [id, address])
        users.push(id)
        return { id, address }
      }
      const charge = (u: { id: string; address: string }, micro: number, minutesAgo: number) =>
        query(`insert into credit_charges (id, user_id, run_id, seq, account, cost_usd, amount_micro, ref, status, created_at) values ($1, $2, $3, 1, $4, 0, $5, $6, 'pending', $7)`,
          [newId('chg'), u.id, newId('run'), u.address, micro, `0x${randomToken()}`, new Date(T0 - minutesAgo * 60_000)])

      const busy = await account() // reaches the minimum
      await charge(busy, 30_000, 5); await charge(busy, 25_000, 2)
      const quiet = await account() // small and young: waits
      await charge(quiet, 620, 3)
      const idle = await account() // small but old: settles
      await charge(idle, 620, 90); await charge(idle, 700, 10)

      const made = await planSettlements(T0)
      const settlements = await query<{ id: string; account: string; amount_micro: string; ref: string; status: string }>(
        'select id, account, amount_micro::text, ref, status from credit_settlements where id = any($1)', [made])
      const byAccount = Object.fromEntries(settlements.map((s) => [s.account, s]))
      assert.equal(byAccount[busy.address]?.amount_micro, '55000')
      assert.equal(byAccount[idle.address]?.amount_micro, '1320')
      assert.equal(byAccount[quiet.address], undefined)
      for (const s of settlements) {
        assert.equal(s.ref, settlementRef(s.id))
        assert.equal(s.status, 'pending')
      }
      const [{ n }] = await query<{ n: string }>(`select count(*)::text as n from credit_charges where user_id = $1 and settlement_id is null`, [quiet.id])
      assert.equal(n, '1')
      // Charges stay pending until the settlement lands, so they keep counting against the owner's credits.
      const [{ pending }] = await query<{ pending: string }>(`select count(*)::text as pending from credit_charges where user_id = $1 and status = 'pending'`, [busy.id])
      assert.equal(pending, '2')

      // Planning again finds nothing new for the settled accounts: no charge is claimed twice.
      const again = await planSettlements(T0)
      const [{ dup }] = await query<{ dup: string }>(`select count(*)::text as dup from credit_settlements where id = any($1) and account = any($2)`, [again, [busy.address, idle.address]])
      assert.equal(dup, '0')
    } finally {
      Object.assign(config, { settleMinCredits: saved.min, settleMaxCredits: saved.max, settleMaxAgeMinutes: saved.age })
      // Users first (their charges go with them), then the settlements those charges pointed at.
      const accounts = (await query<{ a: string }>('select wallet_address as a from users where id = any($1)', [users])).map((r) => r.a)
      await query('delete from users where id = any($1)', [users])
      await query('delete from credit_settlements where account = any($1)', [accounts])
    }
  })
})
