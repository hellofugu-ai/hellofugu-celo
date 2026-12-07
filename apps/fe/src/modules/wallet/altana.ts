"use client"

// The owner's side of a Mind's wallet, in the browser: an Altana smart agentic wallet whose admin is the owner's
// passkey (it never leaves the device), and a session key the owner grants the Mind with spend caps, a contract
// allowlist and an expiry, enforced on chain. The session key is made here and handed to the backend over the
// signed-in API; the backend can then act only inside those limits. Revoking is one passkey transaction.
import { agentIdentityFile, ALTANA_AGENT_TAG, buildErc8004RegisterCall, createClient, encodeErc8004AgentUri, networkByChainId, serializeSession, signerFromPasskey, signerFromPrivateKey, type AgentIdentityOutcome, type Session } from "@altananetwork/sdk"
import type { Address, Hex } from "viem"
import { generatePrivateKey } from "viem/accounts"
import type { ChainInfo } from "@/lib/chain"

export type PasskeyWallet = Awaited<ReturnType<ReturnType<typeof createClient>["createPasskeyWallet"]>>

export function altanaClient(info: ChainInfo) {
  const network = networkByChainId(info.chainId)
  if (!network) throw new Error(`Altana does not support ${info.name}`)
  // The ERC-8021 tag rides on the owner's own transactions too (grant, revoke, identity), not only the Mind's.
  return createClient({ chains: [network], ...(info.attribution.codes.length ? { appCode: info.attribution.codes } : {}) })
}

// A new passkey wallet's admin key is written on chain (Altana's KeyStore) only with its first transaction, the grant.
// Until then the SDK can't recover it from the passkey: WebAuthn returns a passkey's public key only when it is made.
// So the public half (wallet address, passkey id, public key; nothing secret) is kept on this device from creation,
// and "Use a passkey I made" falls back to it for a wallet that was made here but never granted (Axel, 29 Nov 2026).
const PENDING_KEY = "hellofugu.altana.passkeys"
type SavedPasskey = { address: string; credential: { id: string; publicKey: string; rpId?: string }; chainId?: number }

/**
 * The saved wallets that work on this chain. A passkey wallet is provisioned only on the chains its client was made
 * for: one made on Celo Sepolia has the same address on Celo mainnet but no account there, so funds sent to it on
 * mainnet were stranded (7 Dec 2026, altana-sdk #191). Entries saved before chain ids were kept were all made on a
 * testnet, so they are offered on testnets only.
 */
export function onChain<T extends { chainId?: number }>(saved: T[], chainId: number, testnet: boolean): T[] {
  return saved.filter((p) => (p.chainId === undefined ? testnet : p.chainId === chainId))
}

function savedPasskeys(): SavedPasskey[] {
  try {
    return JSON.parse(localStorage.getItem(PENDING_KEY) ?? "[]") as SavedPasskey[]
  } catch {
    return []
  }
}

function savePasskey(address: string, credential: unknown, chainId: number) {
  try {
    const c = credential as { id?: string; publicKey?: unknown; rpId?: string }
    if (!c?.id || typeof c.publicKey !== "string") return
    const rest = savedPasskeys().filter((p) => p.address.toLowerCase() !== address.toLowerCase())
    localStorage.setItem(PENDING_KEY, JSON.stringify([...rest, { address, chainId, credential: { id: c.id, publicKey: c.publicKey, ...(c.rpId ? { rpId: c.rpId } : {}) } }].slice(-20)))
  } catch {
    // Storage blocked: recovery then needs the wallet to have made its first transaction.
  }
}

/** After the grant the admin key is on chain and the SDK recovers the wallet from there: drop the local copy. */
export function forgetWalletMadeHere(address: string) {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify(savedPasskeys().filter((p) => p.address.toLowerCase() !== address.toLowerCase())))
  } catch {
    // Storage blocked: nothing was saved either.
  }
}

/**
 * Wallets made with a passkey in this browser, newest first, as wallets the dialog can continue with (their passkey is
 * asked for at the grant). The owner's passkey list shows every one by the same name, so picking the right one there
 * is easy to get wrong (seen 29 Nov).
 */
export function walletsMadeHere(info: ChainInfo): PasskeyWallet[] {
  // Wallets made here, and granted wallets whose passkey this browser knows (after a revoke, "Grant a new session"
  // continues with the same wallet without the picker).
  const seen = new Set<string>()
  return onChain([...knownOwners(), ...savedPasskeys()], info.chainId, info.testnet)
    .filter((p) => !seen.has(p.address.toLowerCase()) && seen.add(p.address.toLowerCase()))
    .reverse()
    .map((p) => ({ address: p.address as Address, signer: signerFromPasskey({ kind: "webauthn", ...p.credential } as Parameters<typeof signerFromPasskey>[0]) }) as PasskeyWallet)
}

/** A new wallet whose admin is a new passkey on this device (the browser asks for Face ID, Touch ID or a key). */
export async function createPasskeyWallet(info: ChainInfo, mindName: string) {
  // A name the passkey picker can tell apart: four passkeys all named "HelloFugu rusdi" made the right one a guess (3 Dec).
  const made = new Date().toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
  const wallet = await altanaClient(info).createPasskeyWallet({ name: `HelloFugu ${mindName} · ${made}`.slice(0, 60) })
  savePasskey(wallet.address, (wallet.signer as { credential?: unknown }).credential, info.chainId)
  return wallet
}

/** The wallet behind a passkey the owner already made (the browser asks which one). */
export async function recoverPasskeyWallet(info: ChainInfo): Promise<PasskeyWallet> {
  try {
    const w = await altanaClient(info).recoverFromPasskey({ chainId: info.chainId })
    rememberOwner(w.address, (w.signer as { credential?: unknown }).credential, info.chainId)
    return w
  } catch (err) {
    const m = err instanceof Error ? err.message : String(err)
    const address = /no keys registered/i.test(m) ? m.match(/wallet (0x[0-9a-fA-F]{40})/)?.[1] : undefined
    if (!address) throw err
    const saved = onChain(savedPasskeys(), info.chainId, info.testnet).find((p) => p.address.toLowerCase() === address.toLowerCase())
    if (!saved) throw new Error(`NOT_ACTIVATED_ELSEWHERE ${address}`)
    return { address: saved.address as Address, signer: signerFromPasskey({ kind: "webauthn", ...saved.credential } as Parameters<typeof signerFromPasskey>[0]) } as PasskeyWallet
  }
}

// Which passkey is the admin of which granted wallet, once the owner has picked it: the OS passkey picker lists every
// passkey for this site by the same name and in last-used order, so finding the right one again by position failed
// (Axel, 3 Dec: four "HelloFugu rusdi" passkeys, three for wallets never activated). Public halves only.
const OWNER_KEY = "hellofugu.altana.owners"

function knownOwners(): SavedPasskey[] {
  try {
    return JSON.parse(localStorage.getItem(OWNER_KEY) ?? "[]") as SavedPasskey[]
  } catch {
    return []
  }
}

function rememberOwner(address: string, credential: unknown, chainId: number) {
  try {
    const c = credential as { id?: string; publicKey?: unknown; rpId?: string }
    if (!c?.id || typeof c.publicKey !== "string") return
    const rest = knownOwners().filter((p) => p.address.toLowerCase() !== address.toLowerCase())
    localStorage.setItem(OWNER_KEY, JSON.stringify([...rest, { address, chainId, credential: { id: c.id, publicKey: c.publicKey, ...(c.rpId ? { rpId: c.rpId } : {}) } }].slice(-50)))
  } catch {
    // Storage blocked: the picker is asked each time.
  }
}

/**
 * The admin passkey of this wallet. Asks the browser only for the passkey it already knows for the wallet (no picker);
 * otherwise opens the picker, and remembers the passkey once it proves to be this wallet's. Throws
 * `NOT_ACTIVATED_ELSEWHERE <address>` when the picked passkey belongs to another wallet.
 */
export async function ownerPasskeyFor(info: ChainInfo, address: string): Promise<PasskeyWallet> {
  const known = onChain([...knownOwners(), ...savedPasskeys()], info.chainId, info.testnet).find((p) => p.address.toLowerCase() === address.toLowerCase())
  if (known) return { address: known.address as Address, signer: signerFromPasskey({ kind: "webauthn", ...known.credential } as Parameters<typeof signerFromPasskey>[0]) } as PasskeyWallet
  const w = await recoverPasskeyWallet(info)
  if (w.address.toLowerCase() !== address.toLowerCase()) throw new Error(`NOT_ACTIVATED_ELSEWHERE ${w.address}`)
  rememberOwner(w.address, (w.signer as { credential?: unknown }).credential, info.chainId)
  return w
}

/** After a grant, keep the admin passkey known for this wallet (its next revoke or registration needs no picker). */
export function rememberOwnerPasskey(info: ChainInfo, wallet: PasskeyWallet) {
  rememberOwner(wallet.address, (wallet.signer as { credential?: unknown }).credential, info.chainId)
}

export type GrantInput = {
  calls: { to: Address }[]
  spend: { token: Address; limit: bigint; period: "day" }[]
  expiryDays: number
  /** Record the session key in Altana's KeyStore so anyone can verify it (costs a registration fee in CELO). */
  register: boolean
}

// The session pays its relay fees in a dollar stablecoin it may spend (proven on Celo Sepolia 29 Nov: without it, a
// session limited to stablecoins cannot pay the relay and every call fails).
/** The tokens Altana's relay fee may be paid in: the chain's dollar stablecoins (the relay picks the first one held). */
export const feeTokensOf = (info: ChainInfo) => info.stablecoins.filter((t) => t.currency === "USD").map((t) => t.address)

// x402 payments (the Mind hiring an agent per request) are ERC-1271 signatures from the wallet, and the account only
// accepts a session key's signature from a checker it approved for that key: the token (EIP-3009 rail) and Permit2.
// `x402Tokens` adds those approvals to the grant's own intent. Without them every x402 payment from a browser-granted
// session was refused at the facilitator (`invalid_exact_evm_payload_signature`; Altana's checkX402Approvals:
// checkerApproved false, Celo Sepolia, 2 Dec 2026). The same dollar stablecoins as the relay fee.
const x402TokensOf = feeTokensOf

const permissionsOf = (input: GrantInput) => ({
  calls: input.calls.map((c) => ({ to: c.to })),
  spend: input.spend.map((s) => ({ token: s.token, limit: s.limit, period: s.period })),
})

/** What the grant would cost on chain, before the owner signs anything. */
export async function quoteGrant(info: ChainInfo, wallet: PasskeyWallet, input: GrantInput) {
  return altanaClient(info).quoteGrantSession({
    wallet,
    signer: wallet.signer,
    feeToken: feeTokensOf(info),
    permissions: permissionsOf(input),
    expiry: Math.floor(Date.now() / 1000) + input.expiryDays * 86_400,
    register: input.register,
    x402Tokens: x402TokensOf(info),
  } as never)
}

/**
 * Grants the Mind a session (one passkey signature). Returns what the backend needs: the session's public half and
 * its key. The key is never stored in the browser.
 */
export async function grantMindSession(info: ChainInfo, wallet: PasskeyWallet, input: GrantInput) {
  const sessionPrivateKey = generatePrivateKey()
  const granted = await altanaClient(info).grantSession({
    wallet,
    signer: wallet.signer,
    sessionSigner: signerFromPrivateKey(sessionPrivateKey),
    feeToken: feeTokensOf(info),
    permissions: permissionsOf(input),
    expiry: Math.floor(Date.now() / 1000) + input.expiryDays * 86_400,
    register: input.register,
    x402Tokens: x402TokensOf(info),
  } as never)
  if (granted.status !== "granted") throw new Error("The wallet did not grant the session. Nothing was changed.")
  return {
    address: wallet.address as Address,
    sessionPrivateKey: sessionPrivateKey as Hex,
    session: serializeSession(granted as unknown as Session),
    grantTx: granted.transactionHash as Hex | undefined,
    agentIdentity: (granted as unknown as { agentIdentity?: { agentId?: bigint | string; transactionHash?: Hex } }).agentIdentity,
  }
}

const identityOf = (info: ChainInfo, mindName: string) => ({ name: `${mindName} (HelloFugu)`, description: `A HelloFugu Mind acting from its owner's Altana wallet on ${info.name}.` })

/**
 * What registering the wallet's ERC-8004 identity costs, priced by the relay for the same call the SDK sends (the
 * record is stored on chain, so it is not cheap: 3.49M gas, 0.82 USDC on Celo Sepolia, 30 Nov 2026). Only works once
 * the wallet is active (after the grant); before that the relay refuses to price it.
 */
export async function quoteIdentity(info: ChainInfo, wallet: PasskeyWallet, mindName: string) {
  const network = networkByChainId(info.chainId)!
  const file = agentIdentityFile(network, wallet.address as Address, identityOf(info, mindName))
  const call = buildErc8004RegisterCall(info.chainId, encodeErc8004AgentUri(file), [ALTANA_AGENT_TAG])
  return altanaClient(info).quoteExecute({ wallet, signer: wallet.signer, calls: call, agentIdentity: false, feeToken: feeTokensOf(info) } as never)
}

/**
 * The wallet's ERC-8004 agent identity: registered now if it has none (a passkey wallet approves it). The relay fee
 * is paid in a USD stablecoin, as for the grant; never thrown, the outcome says what happened (30 Nov 2026: it failed
 * for lack of USDC after the grant, and the app hid that).
 */
export async function registerIdentity(info: ChainInfo, wallet: PasskeyWallet, mindName: string) {
  const out = await altanaClient(info).registerAgentIdentity({
    wallet,
    signer: wallet.signer,
    identity: identityOf(info, mindName),
    feeToken: feeTokensOf(info),
  } as never)
  const o = out as AgentIdentityOutcome
  return o.status === "registered"
    ? { status: o.status, agentId: o.agentId, txHash: o.transactionHash ?? null }
    : { status: o.status, agentId: null, txHash: null, reason: o.reason }
}

/** Revokes the Mind's session on chain (one passkey signature). */
export async function revokeMindSession(info: ChainInfo, wallet: PasskeyWallet, sessionPublicKey: Hex) {
  // The relay fee in a dollar stablecoin, like the grant: without feeToken it was asked in CELO, which a wallet funded
  // for its grant rarely has left ("Quote has asset deficits", Axel, 3 Dec).
  return altanaClient(info).revokeSession({ wallet, signer: wallet.signer, session: sessionPublicKey, feeToken: feeTokensOf(info) } as never)
}
