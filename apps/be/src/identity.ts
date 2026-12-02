// Each Mind's agent identities, owned by the Mind's owner:
//  - ERC-8004: the agent identity NFT of the Mind's Altana wallet (Altana registers it on the wallet's first action,
//    or the owner registers it from the wallet screen). The backend only records an id it has checked on chain:
//    the registry's ownerOf(agentId) must be the Mind's wallet or the owner's own address.
//  - Self Agent ID (linked mode): a soulbound NFT that binds a fresh agent key to the owner's passport proof, held by the
//    owner's wallet. The backend starts the registration with Self's API, the owner scans the QR code in the Self app,
//    and the backend keeps polling until it is minted, then stores the agent key encrypted (AAD `self:{mindId}`).
// Both registries come from chains/chains.json, so another chain only needs its entry.
import { requestRegistration, getAgentsForHuman, SelfAgent, type RegistrationSession } from '@selfxyz/agent-sdk'
import { getAddress, parseAbi, type Address } from 'viem'
import { z } from 'zod'
import { chain, rpc } from './chain.ts'
import { config } from './config.ts'
import { decrypt, encrypt } from './crypto.ts'
import { query } from './db.ts'
import { HttpError } from './http.ts'

const ERC721 = parseAbi(['function ownerOf(uint256 tokenId) view returns (address)', 'function tokenURI(uint256 tokenId) view returns (string)'])

type Row = { erc8004_agent_id: string | null; erc8004_tx: string | null; self_agent_id: string | null; self_agent_address: string | null; self_status: string | null; updated_at: Date }

async function row(mindId: string): Promise<Row | null> {
  const [r] = await query<Row>('select erc8004_agent_id, erc8004_tx, self_agent_id, self_agent_address, self_status, updated_at from mind_identities where mind_id = $1', [mindId])
  return r ?? null
}

// Self sessions in progress, by Mind (the token rotates on every poll, so the live object is kept here).
const live = new Map<string, { session: RegistrationSession; scanUrl: string; deepLink: string; expiresAt: string; instructions: string[] }>()
// Last time Self's public API was asked about a pending row with no live session (it shares a 20/min per-IP limit).
const lastLookup = new Map<string, number>()

export async function getIdentity(mindId: string, ownerAddress: string) {
  const r = await row(mindId)
  const selfLive = live.get(mindId)
  // After a restart the session object is gone: ask Self's public API whether the agent was minted for this owner.
  if (r?.self_status === 'pending' && !selfLive && r.self_agent_address && chain.self && ownerAddress.startsWith('0x') && Date.now() - (lastLookup.get(mindId) ?? 0) > 60_000) {
    lastLookup.set(mindId, Date.now())
    const agents = await getAgentsForHuman(ownerAddress, { network: chain.self.network }).catch(() => null)
    const found = (agents as { agents?: { agentId: number; agentAddress?: string }[] } | null)?.agents?.find((a) => a.agentAddress?.toLowerCase() === r.self_agent_address!.toLowerCase())
    if (found) await query(`update mind_identities set self_agent_id = $2, self_status = 'verified', updated_at = now() where mind_id = $1`, [mindId, String(found.agentId)])
  }
  const now = await row(mindId)
  const erc = chain.erc8004
  return {
    chainId: chain.chainId,
    erc8004: now?.erc8004_agent_id
      ? { agentId: now.erc8004_agent_id, registry: erc?.identityRegistry ?? null, txHash: now.erc8004_tx, url: erc?.scanSlug ? `${erc.scan}/agents/${erc.scanSlug}/${now.erc8004_agent_id}` : erc ? `${chain.explorer}/nft/${erc.identityRegistry}/${now.erc8004_agent_id}` : null }
      : null,
    self: now?.self_status
      ? {
          status: now.self_status,
          agentId: now.self_agent_id,
          agentAddress: now.self_agent_address,
          registry: chain.self?.agentRegistry ?? null,
          ...(now.self_status === 'pending' && selfLive ? { scanUrl: selfLive.scanUrl, deepLink: selfLive.deepLink, expiresAt: selfLive.expiresAt, instructions: selfLive.instructions } : {}),
        }
      : null,
    selfAvailable: !!chain.self,
    mockPassport: chain.testnet,
  }
}

export const erc8004Schema = z.object({ agentId: z.string().regex(/^\d{1,78}$/), txHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/).optional() })

/** Records the Mind's ERC-8004 agent id after checking on chain who owns it. */
export async function linkErc8004(mindId: string, ownerAddress: string, walletAddress: string | null, body: z.infer<typeof erc8004Schema>) {
  if (!chain.erc8004) throw new HttpError(409, 'erc8004_not_on_this_chain')
  const holder = await rpc().readContract({ address: chain.erc8004.identityRegistry, abi: ERC721, functionName: 'ownerOf', args: [BigInt(body.agentId)] }).catch(() => null) as Address | null
  if (!holder) throw new HttpError(400, 'agent_not_found')
  const allowed = [ownerAddress, walletAddress].filter((a): a is string => !!a && a.startsWith('0x')).map((a) => a.toLowerCase())
  if (!allowed.includes(holder.toLowerCase())) throw new HttpError(400, 'agent_not_yours', { holder: getAddress(holder) })
  await query(
    `insert into mind_identities (mind_id, erc8004_agent_id, erc8004_tx) values ($1, $2, $3)
     on conflict (mind_id) do update set erc8004_agent_id = excluded.erc8004_agent_id, erc8004_tx = excluded.erc8004_tx, updated_at = now()`,
    [mindId, body.agentId, body.txHash ?? null])
}

/** Starts a Self Agent ID registration (linked mode) for the Mind; the owner scans the QR code in the Self app. */
export async function startSelf(mindId: string, ownerAddress: string) {
  if (!chain.self) throw new HttpError(409, 'self_not_on_this_chain')
  if (!ownerAddress.startsWith('0x')) throw new HttpError(403, 'demo_not_allowed')
  const existing = await row(mindId)
  if (existing?.self_status === 'verified') throw new HttpError(409, 'self_already_verified')
  // A session still open for this Mind is shown again rather than replaced: a second session used to delete the new
  // one's live entry and mark it failed when the first one ended (30 Nov 2026, read against Self's docs).
  const open = live.get(mindId)
  if (open && existing?.self_status === 'pending' && Date.parse(open.expiresAt) > Date.now()) {
    return { scanUrl: open.scanUrl, deepLink: open.deepLink, agentAddress: open.session.agentAddress, expiresAt: open.expiresAt, instructions: open.instructions, mockPassport: chain.testnet }
  }
  let session: RegistrationSession
  try {
    session = await requestRegistration({ mode: 'linked', network: chain.self.network, humanAddress: getAddress(ownerAddress), disclosures: { minimumAge: 18, ofac: true } })
  } catch (e) {
    throw new HttpError(503, 'self_unreachable', { reason: (e as Error).message.slice(0, 120) })
  }
  live.set(mindId, { session, scanUrl: session.scanUrl, deepLink: session.deepLink, expiresAt: session.expiresAt, instructions: session.humanInstructions })
  await query(
    `insert into mind_identities (mind_id, self_agent_address, self_status) values ($1, $2, 'pending')
     on conflict (mind_id) do update set self_agent_address = excluded.self_agent_address, self_agent_id = null, self_status = 'pending', updated_at = now()`,
    [mindId, session.agentAddress.toLowerCase()])
  // Wait in the background; the FE polls GET …/identity. Every update names this session's agent address, so a session
  // that ends after a newer one started never touches the newer row.
  const agent = session.agentAddress.toLowerCase()
  void session.waitForCompletion({ timeoutMs: 30 * 60_000 }).then(async (done) => {
    const key = await session.exportKey().catch((e: Error) => { console.log('self key export failed', JSON.stringify({ mindId, reason: e.message.slice(0, 120) })); return null })
    await query(`update mind_identities set self_agent_id = $2, self_status = 'verified', self_key_ciphertext = $3, updated_at = now() where mind_id = $1 and self_agent_address = $4`,
      [mindId, String(done.agentId), key ? encrypt(config.secretsMasterKey, key, `self:${mindId}`) : null, agent])
  }, async (e: Error) => {
    console.log('self registration ended', JSON.stringify({ mindId, reason: e.message.slice(0, 120) }))
    // Self's deep link never expires and a late scan still mints, so a timeout leaves the row pending: GET …/identity
    // then finds the agent through Self's public API. Anything else marks it failed.
    if (/did not complete within|time ?out|timed out|expired/i.test(e.message)) return
    await query(`update mind_identities set self_status = 'failed', updated_at = now() where mind_id = $1 and self_status = 'pending' and self_agent_address = $2`, [mindId, agent])
  }).finally(() => { if (live.get(mindId)?.session === session) live.delete(mindId) })
  return { scanUrl: session.scanUrl, deepLink: session.deepLink, agentAddress: session.agentAddress, expiresAt: session.expiresAt, instructions: session.humanInstructions, mockPassport: chain.testnet }
}

/**
 * Self's agent signature headers for one outgoing request, when the Mind has a verified Self Agent ID with its key
 * stored; otherwise none. x402 sellers that only serve human-backed agents check them (ours: src/x402Sell.ts). Each
 * call signs anew (timestamp + method + path + body hash): sellers accept a signature once.
 */
export async function selfHeaders(mindId: string, method: string, url: string, body?: string): Promise<Record<string, string>> {
  if (!chain.self) return {}
  const [r] = await query<{ self_key_ciphertext: string | null }>(`select self_key_ciphertext from mind_identities where mind_id = $1 and self_status = 'verified'`, [mindId])
  if (!r?.self_key_ciphertext) return {}
  const agent = new SelfAgent({ privateKey: decrypt(config.secretsMasterKey, r.self_key_ciphertext, `self:${mindId}`), network: chain.self.network })
  return agent.signRequest(method, url, body)
}
