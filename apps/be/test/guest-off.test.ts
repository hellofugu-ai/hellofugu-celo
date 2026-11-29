// Turning guest mode off signs existing guests out (every user signs in with a wallet).
// Its own file, so its own process: it flips config.demoMode, which the suites in api.test.ts run in parallel against.
import assert from 'node:assert/strict'
import type { IncomingMessage } from 'node:http'
import { after, test } from 'node:test'
import { randomBytes } from 'node:crypto'

// CI has no .env: give config what it requires before it is imported (as api.test.ts does).
process.env.DATABASE_URL ??= 'postgresql://hellofugu:hellofugu-dev-only@localhost:55432/hellofugu'
process.env.SECRETS_MASTER_KEY ??= randomBytes(32).toString('base64')
process.env.ENGINE_API_KEY ??= 'test-engine-key'

const { config } = await import('../src/config.ts')
const { pool, query, migrate } = await import('../src/db.ts')
const { sessionUser, SESSION_COOKIE } = await import('../src/auth.ts')
const { newId, randomToken, sha256 } = await import('../src/crypto.ts')

after(() => pool.end())

const requestWith = (token: string) => ({ headers: { cookie: `${SESSION_COOKIE}=${token}` } }) as IncomingMessage

async function sessionFor(isDemo: boolean) {
  const id = newId('usr')
  const address = isDemo ? `demo:${randomToken()}` : `0x${randomToken().replace(/[^0-9a-f]/g, '0').slice(0, 40).padEnd(40, '0')}`
  await query('insert into users (id, wallet_address, is_demo) values ($1, $2, $3)', [id, address, isDemo])
  const token = randomToken()
  await query('insert into sessions (token_hash, user_id, expires_at) values ($1, $2, $3)', [sha256(token), id, new Date(Date.now() + 60_000)])
  return { id, token }
}

test('a guest session counts only while DEMO_MODE is on; wallet sessions are unaffected', async () => {
  await migrate()
  const saved = config.demoMode
  try {
    const guest = await sessionFor(true)
    const owner = await sessionFor(false)
    config.demoMode = true
    assert.equal((await sessionUser(requestWith(guest.token)))?.id, guest.id)
    config.demoMode = false
    assert.equal(await sessionUser(requestWith(guest.token)), null)
    assert.equal((await sessionUser(requestWith(owner.token)))?.id, owner.id)
    await query('delete from users where id = any($1)', [[guest.id, owner.id]])
  } finally {
    config.demoMode = saved
  }
})
