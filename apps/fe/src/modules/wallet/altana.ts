"use client"

// The owner's side of a Mind's wallet, in the browser: an Altana smart agentic wallet whose admin is the owner's
// passkey (it never leaves the device), and a session key the owner grants the Mind with spend caps, a contract
// allowlist and an expiry, enforced on chain. The session key is made here and handed to the backend over the
// signed-in API; the backend can then act only inside those limits. Revoking is one passkey transaction.
import { createClient, networkByChainId, serializeSession, signerFromPrivateKey, type AgentIdentityOutcome, type Session } from "@altananetwork/sdk"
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

/** A new wallet whose admin is a new passkey on this device (the browser asks for Face ID, Touch ID or a key). */
export async function createPasskeyWallet(info: ChainInfo, mindName: string) {
  return altanaClient(info).createPasskeyWallet({ name: `HelloFugu ${mindName}`.slice(0, 60) })
}

/** The wallet behind a passkey the owner already made (the browser asks which one). */
export async function recoverPasskeyWallet(info: ChainInfo) {
  return altanaClient(info).recoverFromPasskey({ chainId: info.chainId })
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
const feeTokensOf = (info: ChainInfo) => info.stablecoins.filter((t) => t.currency === "USD").map((t) => t.address)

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

/** The wallet's ERC-8004 agent identity: registered now if it has none (a passkey wallet approves it). */
export async function registerIdentity(info: ChainInfo, wallet: PasskeyWallet, mindName: string) {
  const out = await altanaClient(info).registerAgentIdentity({
    wallet,
    signer: wallet.signer,
    identity: { name: `${mindName} (HelloFugu)`, description: `A HelloFugu Mind acting from its owner's Altana wallet on ${info.name}.` },
  } as never)
  const o = out as AgentIdentityOutcome
  return o.status === "registered"
    ? { status: o.status, agentId: o.agentId, txHash: o.transactionHash ?? null }
    : { status: o.status, agentId: null, txHash: null, reason: o.reason }
}

/** Revokes the Mind's session on chain (one passkey signature). */
export async function revokeMindSession(info: ChainInfo, wallet: PasskeyWallet, sessionPublicKey: Hex) {
  return altanaClient(info).revokeSession({ wallet, signer: wallet.signer, session: sessionPublicKey })
}
