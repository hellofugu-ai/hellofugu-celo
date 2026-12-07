"use client"

import { useQuery, useQueryClient } from "@tanstack/react-query"
import { CheckIcon, FingerprintIcon } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { erc20Abi, type Address } from "viem"
import { useBalance, useReadContracts } from "wagmi"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/elements/Spinner"
import { fromUnits } from "@/lib/amount"
import { useChainInfo } from "@/providers/WalletProvider"
import { quoteIdentity, registerIdentity, type PasskeyWallet } from "@/modules/wallet/altana"
import { identityApi } from "@/modules/wallet/api"
import { FundFromWallet } from "@/modules/wallet/components/FundFromWallet"
import { callNeeds, padded, ZERO_ADDRESS } from "@/modules/wallet/data/grantNeeds"

/**
 * Registers the Mind's ERC-8004 agent identity from its Altana wallet: prices it with the relay, asks for what the
 * wallet is missing through "Send from your wallet", then one passkey approval. Used after a grant (in the connect
 * dialog) and from Wallet's identity card. 30 Nov 2026: the registration's relay fee (0.82 USDC on Celo Sepolia) was
 * more than a fresh wallet had left after its grant, and the failure was hidden.
 */
export function RegisterIdentity({ mindId, mindName, wallet, onDone }: { mindId: string; mindName: string; wallet: PasskeyWallet; onDone?: () => void }) {
  const info = useChainInfo()
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const address = wallet.address as Address
  const tokens = info ? info.stablecoins.filter((t) => t.currency === "USD") : []
  const native = useBalance({ address, query: { refetchInterval: 4000 } })
  const balances = useReadContracts({
    contracts: tokens.map((t) => ({ address: t.address, abi: erc20Abi, functionName: "balanceOf" as const, args: [address] })),
    query: { enabled: tokens.length > 0, refetchInterval: 4000 },
  })
  const held = new Map<string, bigint>([[ZERO_ADDRESS, native.data?.value ?? BigInt(0)]])
  tokens.forEach((t, i) => { const v = balances.data?.[i]?.result; held.set(t.address.toLowerCase(), typeof v === "bigint" ? v : BigInt(0)) })
  const heldKey = [...held.values()].map(String).join(",")

  const quote = useQuery({
    queryKey: ["identity-quote", address, heldKey],
    queryFn: () => quoteIdentity(info!, wallet, mindName),
    enabled: Boolean(info && native.data && balances.data),
    retry: false,
    placeholderData: (prev) => prev,
  })
  const priced = Boolean(quote.data) && !quote.isFetching && !quote.isPlaceholderData
  const needs = callNeeds(quote.data, info?.chainId ?? 0)
  const rows = [...needs].map(([token, amount]) => {
    const t = tokens.find((x) => x.address.toLowerCase() === token)
    const symbol = token === ZERO_ADDRESS ? info?.nativeSymbol ?? "" : t?.symbol ?? token
    const decimals = token === ZERO_ADDRESS ? 18 : t?.decimals ?? 18
    const have = held.get(token) ?? BigInt(0)
    return { token, symbol, decimals, amount, have, ok: have >= amount }
  })
  const short = rows.find((r) => !r.ok)
  const ready = priced && !short

  if (!info) return null

  const register = async () => {
    setBusy(true)
    setError(null)
    try {
      const out = await registerIdentity(info, wallet, mindName)
      if (out.status === "registered" && out.agentId) {
        await identityApi.linkErc8004(mindId, { agentId: String(out.agentId), ...(out.txHash ? { txHash: out.txHash } : {}) })
        await queryClient.invalidateQueries({ queryKey: ["minds", mindId, "identity"] })
        toast.success("Identity registered", { description: `${mindName} is agent ${out.agentId} in the ERC-8004 registry.` })
        onDone?.()
      } else if (out.status === "skipped" && out.reason === "already-registered") {
        setError("This wallet already holds an ERC-8004 identity. Nothing was changed.")
      } else {
        setError(`The registration did not go through: ${out.reason ?? out.status}. No changes were made.`)
      }
    } catch (err) {
      const m = err instanceof Error ? err.message.split("\n")[0] : ""
      setError(/NotAllowed|cancel/i.test(m) ? "The passkey was canceled. No changes were made." : `The registration did not go through: ${m.slice(0, 160)}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-3 text-sm">
      <p className="text-muted-foreground">
        The ERC-8004 registry lists {mindName} as an agent held by this wallet, so services can look it up. The record is stored on chain, which costs a relay fee.
      </p>
      {!quote.data && !quote.isError ? <p className="flex items-center gap-2 text-muted-foreground"><Spinner /> Working out the price</p> : null}
      {quote.isError ? <p className="text-muted-foreground">The price could not be checked: {(quote.error as Error).message.split("\n")[0].slice(0, 160)}</p> : null}
      {rows.length ? (
        <ul className="flex flex-col gap-1.5">
          {rows.map((r) => (
            <li key={r.token} className="flex items-start gap-2">
              {priced && r.ok ? <CheckIcon className="mt-0.5 size-4 shrink-0 text-success" /> : <span className="mt-1.5 size-2 shrink-0 rounded-full bg-warning" />}
              <span>{fromUnits(r.amount, r.decimals)} {r.symbol} for the fee. Held: <strong>{fromUnits(r.have, r.decimals)}</strong></span>
            </li>
          ))}
        </ul>
      ) : null}
      {priced && short ? (
        <FundFromWallet key={`id-${short.token}-${short.amount}`} to={address} defaultSymbol={short.symbol} defaultAmount={fromUnits(padded(short.amount - short.have, short.decimals), short.decimals)} />
      ) : null}
      {ready && !busy ? <p className="text-success">The wallet holds enough. Approve the registration with your passkey: this is the transaction itself, separate from opening the wallet.</p> : null}
      {error ? <p className="text-danger">{error}</p> : null}
      <Button disabled={!ready || busy} onClick={() => void register()}>
        {busy || (!priced && !short && !quote.isError) ? <Spinner /> : <FingerprintIcon />} {busy ? "Confirm with your passkey" : short ? "Add funds first" : !priced ? "Checking the price" : "Register with passkey"}
      </Button>
    </div>
  )
}
