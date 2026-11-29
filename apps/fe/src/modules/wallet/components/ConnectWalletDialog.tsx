"use client"

import { useQuery, useQueryClient } from "@tanstack/react-query"
import { CheckIcon, FingerprintIcon, KeyRoundIcon } from "lucide-react"
import { useMemo, useState } from "react"
import { toast } from "sonner"
import type { Address } from "viem"
import { useBalance } from "wagmi"
import { CopyButton } from "@/components/elements/CopyButton"
import { ResponsiveDialog } from "@/components/elements/ResponsiveDialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { fromUnits, toUnits } from "@/lib/amount"
import { mindKeys } from "@/lib/queryKeys"
import { useChainInfo } from "@/providers/WalletProvider"
import { createPasskeyWallet, grantMindSession, quoteGrant, recoverPasskeyWallet, registerIdentity, type GrantInput, type PasskeyWallet } from "@/modules/wallet/altana"
import { identityApi, walletApi } from "@/modules/wallet/api"

type Step = "start" | "fund" | "limits" | "working" | "done"

/** Plain words for the SDK's and the browser's errors; the details stay out of the owner's way. */
function why(err: unknown): string {
  const m = err instanceof Error ? err.message : String(err)
  if (/NotAllowedError|cancel|abort/i.test(m)) return "The passkey prompt was closed. Nothing was changed."
  if (/insufficient|deficit|funds/i.test(m)) return "The wallet doesn't hold enough to pay the network fees yet. Add some, then try again."
  return m.split("\n")[0].slice(0, 160)
}

/**
 * Connect a wallet for a Mind (Altana smart agentic wallet): the owner makes or picks a passkey (the wallet's admin,
 * kept on this device), funds the wallet, sets what the Mind may spend per day and where it may call, then grants a
 * session with one passkey signature. The backend checks the session on chain before it uses it.
 */
export function ConnectWalletDialog({ mindId, mindName, open, onOpenChange }: { mindId: string; mindName: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const info = useChainInfo()
  const queryClient = useQueryClient()
  const [step, setStep] = useState<Step>("start")
  const [wallet, setWallet] = useState<PasskeyWallet | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [caps, setCaps] = useState<Record<string, string>>({})
  const [days, setDays] = useState("30")
  const [register, setRegister] = useState(Boolean(info?.testnet))
  const [status, setStatus] = useState("")

  const recommended = useQuery({ queryKey: [...mindKeys.wallet(mindId), "permissions"], queryFn: () => walletApi.permissions(mindId), enabled: open })
  const balance = useBalance({ address: wallet?.address as Address | undefined, query: { enabled: Boolean(wallet), refetchInterval: 4000 } })

  const input: GrantInput | null = useMemo(() => {
    if (!recommended.data || !info) return null
    const spend = recommended.data.spend.flatMap((s) => {
      const t = info.stablecoins.find((x) => x.address.toLowerCase() === s.token.toLowerCase())
      const limit = toUnits(caps[s.symbol] ?? fromUnits(s.limit, t?.decimals ?? 6), t?.decimals ?? 6)
      return limit && limit > BigInt(0) ? [{ token: s.token as Address, limit, period: "day" as const }] : []
    })
    const d = Math.min(90, Math.max(1, Number(days) || 30))
    return { calls: recommended.data.calls.map((c) => ({ to: c.to as Address })), spend, expiryDays: d, register }
  }, [recommended.data, info, caps, days, register])

  const quote = useQuery({
    queryKey: ["grant-quote", wallet?.address, JSON.stringify(input, (_k, v) => (typeof v === "bigint" ? v.toString() : v))],
    queryFn: () => quoteGrant(info!, wallet!, input!),
    enabled: Boolean(info && wallet && input && step !== "start"),
    retry: false,
  })
  const needed = useMemo(() => {
    const lines = (quote.data as unknown as { lines?: { needed?: string | bigint; feeToken?: string }[] } | undefined)?.lines ?? []
    const native = lines.filter((l) => !l.feeToken || /^0x0+$/.test(l.feeToken)).reduce((a, l) => a + BigInt(l.needed ?? 0), BigInt(0))
    return native
  }, [quote.data])
  const enough = balance.data ? balance.data.value >= needed : false

  if (!info) return null

  const pick = async (make: boolean) => {
    setBusy(true)
    setError(null)
    try {
      const w = make ? await createPasskeyWallet(info, mindName) : await recoverPasskeyWallet(info)
      setWallet(w)
      setStep("fund")
    } catch (err) {
      setError(why(err))
    } finally {
      setBusy(false)
    }
  }

  const grant = async () => {
    if (!wallet || !input) return
    setStep("working")
    setError(null)
    try {
      setStatus("Waiting for your passkey to grant the session…")
      const granted = await grantMindSession(info, wallet, input)
      setStatus("Saving the session…")
      await walletApi.connect(mindId, { address: granted.address, sessionPrivateKey: granted.sessionPrivateKey, session: granted.session, grantTx: granted.grantTx })
      // The wallet's ERC-8004 agent identity, held by the wallet the owner controls.
      setStatus("Registering the Mind's ERC-8004 identity…")
      const id = granted.agentIdentity?.agentId !== undefined ? { agentId: String(granted.agentIdentity.agentId), txHash: granted.agentIdentity.transactionHash ?? null } : await registerIdentity(info, wallet, mindName).catch(() => null)
      if (id?.agentId) await identityApi.linkErc8004(mindId, { agentId: id.agentId, ...(id.txHash ? { txHash: id.txHash } : {}) }).catch(() => undefined)
      await queryClient.invalidateQueries({ queryKey: mindKeys.wallet(mindId) })
      await queryClient.invalidateQueries({ queryKey: ["minds", mindId, "identity"] })
      setStep("done")
      toast.success("Wallet connected", { description: `${mindName} can now pay inside the limits you set.` })
    } catch (err) {
      setError(why(err))
      setStep("limits")
    }
  }

  const close = (next: boolean) => {
    if (!next && step === "working") return
    onOpenChange(next)
    if (!next) {
      setStep("start")
      setError(null)
    }
  }

  const native = info.nativeSymbol
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={close}
      title={step === "done" ? "Wallet connected" : `Connect a wallet for ${mindName}`}
      description={
        step === "start" ? `${mindName} gets its own Altana smart wallet on ${info.name}. You hold it with a passkey on this device; ${mindName} only gets a session with the limits you set, which you can revoke at any time.`
          : step === "fund" ? `Add a little ${native} for the network fees, and the stablecoins ${mindName} will pay with.`
            : step === "limits" ? `What ${mindName} may do. The wallet refuses anything outside these limits on chain, even if ${mindName} is fooled.`
              : step === "working" ? status
                : `${mindName} can pay, convert and top up your credits inside these limits. Revoke the session from Wallet at any time.`
      }
      footer={
        step === "start" ? (
          <>
            <Button variant="outline" disabled={busy} onClick={() => void pick(false)}><KeyRoundIcon /> Use a passkey I made</Button>
            <Button disabled={busy} onClick={() => void pick(true)}><FingerprintIcon /> Create with a passkey</Button>
          </>
        ) : step === "fund" ? (
          <Button disabled={!enough && needed > BigInt(0)} onClick={() => setStep("limits")}>{enough || needed === BigInt(0) ? "Continue" : `Waiting for ${native}…`}</Button>
        ) : step === "limits" ? (
          <>
            <Button variant="outline" onClick={() => setStep("fund")}>Back</Button>
            <Button disabled={!input || input.spend.length === 0} onClick={() => void grant()}>Grant with passkey</Button>
          </>
        ) : step === "done" ? (
          <Button onClick={() => close(false)}><CheckIcon /> Done</Button>
        ) : null
      }
    >
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {step === "fund" && wallet ? (
        <div className="flex flex-col gap-3 text-sm">
          <div className="flex items-center gap-2 rounded-md bg-muted p-3">
            <span className="min-w-0 flex-1 truncate font-mono text-xs">{wallet.address}</span>
            <CopyButton text={wallet.address} label="Copy address" />
          </div>
          <p>
            Balance: <strong>{balance.data ? fromUnits(balance.data.value, 18).slice(0, 8) : "…"} {native}</strong>
            {needed > BigInt(0) ? <> . Needed for the grant: <strong>{fromUnits(needed, 18).slice(0, 8)} {native}</strong></> : null}
          </p>
          <p className="text-muted-foreground">Send it from any wallet. {info.faucet ? <>On {info.name} you can get test {native} from the <a className="underline" href={info.faucet} target="_blank" rel="noreferrer">faucet</a>.</> : null}</p>
        </div>
      ) : null}
      {step === "limits" && recommended.data ? (
        <div className="flex flex-col gap-4 text-sm">
          <div className="flex flex-col gap-2">
            <p className="font-medium">Most it may spend per day</p>
            {recommended.data.spend.map((s) => {
              const t = info.stablecoins.find((x) => x.address.toLowerCase() === s.token.toLowerCase())
              return (
                <div key={s.token} className="flex items-center gap-2">
                  <Input inputMode="decimal" className="w-32" value={caps[s.symbol] ?? fromUnits(s.limit, t?.decimals ?? 6)} onChange={(e) => setCaps((c) => ({ ...c, [s.symbol]: e.target.value }))} aria-label={`${s.symbol} per day`} />
                  <span>{s.symbol}</span>
                </div>
              )
            })}
          </div>
          <div className="flex flex-col gap-1">
            <p className="font-medium">It may only call</p>
            <ul className="list-disc pl-5 text-muted-foreground">{recommended.data.calls.map((c) => <li key={c.to}>{c.label}</li>)}</ul>
          </div>
          <div className="flex items-center gap-2">
            <Label htmlFor="days">Session ends after</Label>
            <Input id="days" inputMode="numeric" className="w-20" value={days} onChange={(e) => setDays(e.target.value)} />
            <span>days</span>
          </div>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="font-medium">Record it in Altana&apos;s KeyStore</p>
              <p className="text-muted-foreground">Anyone can then check what {mindName} may do. It costs a registration fee in {native}{info.testnet ? "" : " (about 17 CELO on mainnet)"}.</p>
            </div>
            <Switch checked={register} onCheckedChange={setRegister} aria-label="Record in KeyStore" />
          </div>
          {quote.isError ? <p className="text-muted-foreground">The fee could not be quoted right now; the grant may still work.</p> : null}
        </div>
      ) : null}
    </ResponsiveDialog>
  )
}
