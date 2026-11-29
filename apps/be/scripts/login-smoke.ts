// End-to-end SIWE (EIP-4361) login against a running backend, signed by a fresh random EVM key (an EOA, so the backend
// checks the signature locally and no RPC is needed). It makes a new user each time; the key is thrown away.
// Run: bun run dev (other terminal), then
//   node --env-file=.env --import tsx scripts/login-smoke.ts [http://localhost:4000] [cookie-file]
// With a cookie file, the session cookie ("hf_session=…") is written there for curl: curl -b "$(cat cookie-file)" …
import { writeFileSync } from 'node:fs'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { createSiweMessage } from 'viem/siwe'

const base = process.argv[2] ?? `http://localhost:${process.env.PORT ?? 4000}`
const account = privateKeyToAccount(generatePrivateKey())

const challenge = await (await fetch(`${base}/v1/auth/challenge`, { method: 'POST' })).json()
const message = createSiweMessage({
  address: account.address, domain: challenge.domain, uri: challenge.uri, chainId: challenge.chainId,
  nonce: challenge.nonce, statement: challenge.statement, version: challenge.version,
})
const login = await fetch(`${base}/v1/auth/login`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', origin: challenge.uri },
  body: JSON.stringify({ message, signature: await account.signMessage({ message }) }),
})
console.log('login', login.status, await login.text())
const cookie = login.headers.get('set-cookie')?.split(';')[0]
if (cookie && process.argv[3]) writeFileSync(process.argv[3], cookie, { mode: 0o600 })
console.log('GET /v1/me with session   ', (await fetch(`${base}/v1/me`, { headers: cookie ? { cookie } : {} })).status)
console.log('GET /v1/me without session', (await fetch(`${base}/v1/me`)).status)
