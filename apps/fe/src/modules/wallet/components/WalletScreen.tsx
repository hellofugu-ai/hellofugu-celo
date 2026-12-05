"use client"

import { useQuery, useQueryClient } from "@tanstack/react-query"
import { BadgeCheckIcon, CheckIcon, CircleSlashIcon, FileDownIcon, FileSpreadsheetIcon, FingerprintIcon, HourglassIcon, PlusIcon, ShieldCheckIcon, WalletIcon, XIcon } from "lucide-react"
import { useState, type ReactNode } from "react"
import { toast } from "sonner"
import type { Address, Hex } from "viem"
import { cn } from "cn"
import { CopyButton } from "@/components/elements/CopyButton"
import { RollingAmount } from "@/components/elements/RollingAmount"
import { EmptyState } from "@/components/elements/EmptyState"
import { ErrorRetry } from "@/components/elements/ErrorRetry"
import { PageTitle } from "@/components/elements/PageTitle"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { apiUrl, isApiCode } from "@/lib/api"
import { formatAmount, shortAddress } from "@/lib/format"
import { fromUnits, toUnits } from "@/lib/amount"
import { Logo } from "@/modules/credits/components/LogoSelect"
import { mindKeys } from "@/lib/queryKeys"
import { useChainInfo } from "@/providers/WalletProvider"
import { TryOutLockedDialog, useTryOutLock } from "@/modules/auth/components/TryOutLockedDialog"
import { useIsTryOut } from "@/modules/auth/hooks/useSession"
import { useMind, useMindWallet, usePayments } from "@/modules/minds/hooks/useMinds"
import { ownerPasskeyFor, revokeMindSession, type PasskeyWallet } from "@/modules/wallet/altana"
import { identityApi, walletApi, type ApiWallet } from "@/modules/wallet/api"
import { ConnectWalletDialog } from "@/modules/wallet/components/ConnectWalletDialog"
import { FundFromWallet } from "@/modules/wallet/components/FundFromWallet"
import { RegisterIdentity } from "@/modules/wallet/components/RegisterIdentity"
import { activityLine, filterActivity, spentToday, type ActivityFilter } from "@/modules/wallet/data/activity"

/**
 * Wallet (design "5 · Money", W1): the Mind's Altana smart wallet (the owner holds it with a passkey), its balances,
 * the session the Mind acts under (daily spend caps, the contracts it may call, when it ends) with Revoke, the Mind's
 * agent identities (ERC-8004, Self Agent ID), and recent activity. Try-out users only read.
 */
export function WalletScreen({ mindId }: { mindId: string }) {
  const mind = useMind(mindId).data
  const walletQuery = useMindWallet(mindId)
  const wallet = walletQuery.data
  const demo = useIsTryOut()
  const locked = useTryOutLock()
  const [connect, setConnect] = useState(false)
  const name = mind?.name ?? "Your Mind"
  const sessionLive = Boolean(wallet && !wallet.session.revoked && !wallet.session.expired)
  const start = () => (demo ? locked.lock("wallet") : setConnect(true))

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-4 md:p-6 xl:p-8">
      <PageTitle
        title="Wallet"
        description={wallet ? `${name} acts from your Altana wallet, only inside the session you granted.` : `${name} has no wallet, so it can't pay for anything yet.`}
        actions={wallet && !sessionLive ? <Button onClick={start}>Grant a new session</Button> : undefined}
      />

      {walletQuery.isPending ? (
        <Loading />
      ) : walletQuery.isError ? (
        <Card>
          <ErrorRetry message="Could not read the wallet. Please try again later." onRetry={() => void walletQuery.refetch()} />
        </Card>
      ) : !wallet ? (
        <EmptyState icon={<WalletIcon />} title={`${name} doesn't have a wallet yet`} description={`${name} can chat and plan without one. To let it pay, convert currencies and top up your credits, connect an Altana wallet you hold with a passkey and grant ${name} a session with limits.`}>
          <Button onClick={start}><FingerprintIcon /> Connect a wallet</Button>
        </EmptyState>
      ) : (
        <div className="flex flex-col gap-6 xl:flex-row xl:items-start">
          <div className="flex min-w-0 flex-1 flex-col gap-6">
            <Balance wallet={wallet} name={name} />
            <Activity mindId={mindId} name={name} />
          </div>
          <aside className="flex flex-col gap-6 xl:sticky xl:top-8 xl:w-[380px] xl:shrink-0">
            <SessionCard mindId={mindId} name={name} wallet={wallet} readOnly={demo} onRegrant={start} />
            <IdentityCard mindId={mindId} name={name} readOnly={demo} walletAddress={wallet.address} />
          </aside>
        </div>
      )}

      <TryOutLockedDialog action={locked.action} name={name} onClose={locked.close} />
      {!demo ? <ConnectWalletDialog mindId={mindId} mindName={name} open={connect} onOpenChange={setConnect} /> : null}
    </div>
  )
}

function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cn("flex flex-col gap-4 rounded-lg border border-border bg-surface p-5", className)}>{children}</section>
}

const assetLogo = (symbol: string) => (symbol === "CELO" ? "/logos/chains/celo.svg" : `/logos/tokens/${symbol.toLowerCase().replace("₮", "t")}.svg`)

/**
 * The wallet card (Ancung, 5 Dec 2026, from a preview she picked; the three numbers side by side read untidy, like
 * Credits did): the dollar stablecoins together lead, Add funds beside them (the main button while the wallet is
 * empty), then a row per asset with its logo, the native coin named for what it pays, plain links without icons.
 */
function Balance({ wallet, name }: { wallet: ApiWallet; name: string }) {
  const info = useChainInfo()
  const [adding, setAdding] = useState(false)
  const usd = new Set((info?.stablecoins ?? []).filter((t) => t.currency === "USD").map((t) => t.symbol))
  const dollars = (wallet.balances ?? []).filter((b) => usd.has(b.symbol)).reduce((n, b) => n + (toUnits(b.amount, 18) ?? BigInt(0)), BigInt(0))
  const empty = wallet.balances !== null && dollars === BigInt(0) && (!wallet.native || (toUnits(wallet.native.amount, 18) ?? BigInt(0)) === BigInt(0))
  return (
    <Card>
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm text-muted-foreground">{name}&apos;s wallet</span>
        <span className="flex items-center gap-1 text-sm text-muted-foreground">
          <span className="font-mono">{shortAddress(wallet.address)}</span>
          <CopyButton text={wallet.address} label="Copy address" />
        </span>
      </div>
      {wallet.balances === null ? (
        <p className="text-sm text-muted-foreground">The balances could not be read right now. Please try again later.</p>
      ) : (
        <>
          <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div className="flex flex-col">
              <RollingAmount className="text-[40px] leading-tight font-medium tracking-tight" text={`$${formatAmount(fromUnits(dollars, 18))}`} />
              <span className="mt-1 text-sm text-muted-foreground">in dollar stablecoins</span>
            </div>
            {!adding ? (
              <Button variant={empty ? "default" : "outline"} className="w-full md:w-auto" onClick={() => setAdding(true)}><PlusIcon /> Add funds</Button>
            ) : null}
          </div>
          <div className="flex flex-col">
            {wallet.balances.map((b) => (
              <AssetRow key={b.symbol} symbol={b.symbol} label={b.symbol} amount={b.amount} />
            ))}
            {wallet.native ? <AssetRow symbol={wallet.native.symbol} label={`${wallet.native.symbol}, for network fees`} amount={wallet.native.amount} /> : null}
          </div>
          {empty ? <p className="text-sm text-muted-foreground">{name} can&apos;t pay for anything until the wallet holds some USDC or USDT.</p> : null}
        </>
      )}
      {adding ? <FundFromWallet to={wallet.address as Address} defaultSymbol="USDC" onSent={() => setAdding(false)} /> : null}
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <a className="rounded-sm text-muted-foreground underline-offset-2 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-focus" href={wallet.explorer} target="_blank" rel="noreferrer">View on Explorer</a>
        {wallet.altanaExplorer ? <a className="rounded-sm text-muted-foreground underline-offset-2 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-focus" href={wallet.altanaExplorer} target="_blank" rel="noreferrer">View in Altana</a> : null}
      </div>
      <p className="text-sm text-muted-foreground">Or send stablecoins to this address from any wallet. The wallet is yours, and deleting {name} never locks it.</p>
    </Card>
  )
}

function AssetRow({ symbol, label, amount }: { symbol: string; label: string; amount: string }) {
  return (
    <div className="flex min-h-[34px] items-center justify-between gap-4 text-sm">
      <span className="flex items-center gap-2.5"><Logo src={assetLogo(symbol)} label={symbol} />{label}</span>
      {/* The unit after the number, quieter, so a row never reads as a bare number (Ancung, 5 Dec 2026). */}
      <span className="text-right font-medium tabular-nums">{formatAmount(amount)} <span className="font-normal text-muted-foreground">{symbol}</span></span>
    </div>
  )
}

function SessionCard({ mindId, name, wallet, readOnly, onRegrant }: { mindId: string; name: string; wallet: ApiWallet; readOnly: boolean; onRegrant: () => void }) {
  const info = useChainInfo()
  const queryClient = useQueryClient()
  const payments = usePayments(mindId, 50).data
  const today = payments ? spentToday(payments) : []
  const [busy, setBusy] = useState(false)
  const s = wallet.session
  const ends = new Date(s.expiresAt)

  const revoke = async () => {
    if (!info) return
    setBusy(true)
    try {
      const owner = await ownerPasskeyFor(info, wallet.address)
      // revokeSession never throws for a failed leg: it answers status "failed" with the reason per leg. It went
      // unread, so the backend's check then said 409 session_still_on_chain and the reason was lost (Ancung, 5 Dec).
      const out = (await revokeMindSession(info, owner, s.publicKey as Hex)) as { status?: string; legs?: { kind: string; status: string; reason?: string }[] }
      const stuck = out.legs?.find((l) => l.kind === "account" && l.status === "FAILED")
      if (stuck) {
        console.error("revoke leg failed", out)
        throw new Error(`The wallet did not take the revoke: ${stuck.reason ?? "no reason given"}. The session is still active.`)
      }
      // The account refuses the key once its leg confirmed; the backend reads the chain, which can lag a block.
      for (let i = 0; ; i++) {
        try {
          await walletApi.revoked(mindId)
          break
        } catch (err) {
          if (!isApiCode(err, "session_still_on_chain") || i >= 4) throw err
          await new Promise((r) => setTimeout(r, 2000))
        }
      }
      await queryClient.invalidateQueries({ queryKey: mindKeys.wallet(mindId) })
      toast.success("Session revoked", { description: `${name} can no longer spend from the wallet.` })
    } catch (err) {
      // The passkey picker lists every passkey for this site; one of a wallet that was never activated used to show
      // as a raw code (Axel, 3 Dec).
      console.error("revoke failed", err)
      const m = err instanceof Error ? err.message.split("\n")[0] : ""
      const other = /NOT_ACTIVATED_ELSEWHERE/.test(m) ? m.match(/0x[0-9a-fA-F]{40}/)?.[0] : undefined
      const description = /NOT_ACTIVATED_ELSEWHERE/.test(m)
        ? `That passkey belongs to another wallet${other ? ` (${other.slice(0, 6)}…${other.slice(-4)})` : ""}. Try again and pick the passkey you made for ${wallet.address.slice(0, 6)}…${wallet.address.slice(-4)}. Nothing was changed.`
        : /NotAllowedError|cancel|abort/i.test(m) ? "The passkey prompt was closed. Nothing was changed."
          : isApiCode(err, "session_still_on_chain") ? "The wallet still holds the session key on chain, so it is still active. Please try again in a minute."
          : m.slice(0, 400) || undefined
      toast.error("Could not revoke the session", { description })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[15px] font-semibold">{name}&apos;s session</h2>
        {s.revoked ? <Badge variant="destructive">Revoked</Badge> : s.expired ? <Badge variant="warning">Ended</Badge> : <Badge variant="success">Active</Badge>}
      </div>
      <div className="flex flex-col gap-2 text-sm">
        <p className="font-medium">Most it may spend per day</p>
        {s.spendCaps.length === 0 ? <p className="text-muted-foreground">Nothing: this session cannot spend.</p> : null}
        {s.spendCaps.map((c) => {
          const spent = today.find((t) => t.token === c.symbol)
          return (
            <div key={`${c.symbol}${c.period}`} className="flex justify-between">
              <span>{formatAmount(c.limit)} {c.symbol} a {c.period}</span>
              <span className="text-muted-foreground">{spent ? `${formatAmount(spent.total)} sent today` : "none sent today"}</span>
            </div>
          )
        })}
        <p className="mt-2 font-medium">It may only call</p>
        <ul className="list-disc pl-5 text-muted-foreground">{s.allowedContracts.map((c, i) => <li key={`${c.to}${i}`}>{c.label ?? (c.to ? shortAddress(c.to) : c.signature)}</li>)}</ul>
        <p className="mt-2 text-muted-foreground">{s.revoked ? "Revoked." : s.expired ? `Ended ${ends.toLocaleDateString()}.` : `Ends ${ends.toLocaleDateString()}.`} The wallet enforces these limits on chain, so not even a fooled Mind can go past them.</p>
      </div>
      {!readOnly ? (
        s.revoked || s.expired ? <Button onClick={onRegrant}>Grant a new session</Button> : <Button variant="destructive" disabled={busy} onClick={() => void revoke()}><CircleSlashIcon /> {busy ? "Waiting for your passkey…" : "Revoke session"}</Button>
      ) : null}
    </Card>
  )
}

function IdentityCard({ mindId, name, readOnly, walletAddress }: { mindId: string; name: string; readOnly: boolean; walletAddress: string }) {
  const queryClient = useQueryClient()
  const key = ["minds", mindId, "identity"]
  const q = useQuery({ queryKey: key, queryFn: () => identityApi.get(mindId), refetchInterval: (query) => (query.state.data?.self?.status === "pending" ? 5000 : false) })
  const [starting, setStarting] = useState(false)
  const info = useChainInfo()
  // "Register now": the owner's passkey opens the wallet (it must be this Mind's), then RegisterIdentity prices it,
  // asks for what is missing and registers (30 Nov 2026: wallets connected before this had no identity).
  const [owner, setOwner] = useState<PasskeyWallet | null>(null)
  const [opening, setOpening] = useState(false)
  const openWallet = async () => {
    if (!info) return
    setOpening(true)
    try {
      setOwner(await ownerPasskeyFor(info, walletAddress))
    } catch (err) {
      const m = err instanceof Error ? err.message.split("\n")[0] : ""
      const other = /NOT_ACTIVATED_ELSEWHERE/.test(m) ? m.match(/0x[0-9a-fA-F]{40}/)?.[0] : undefined
      toast.error("Could not open the wallet", { description: /NotAllowed|cancel/i.test(m) ? "The passkey was canceled. No changes were made." : other ? `That passkey opens ${shortAddress(other)}, not ${name}'s wallet ${shortAddress(walletAddress)}. Try again and pick another one.` : m.slice(0, 200) })
    } finally {
      setOpening(false)
    }
  }
  const id = q.data
  const startSelf = async () => {
    setStarting(true)
    try {
      await identityApi.startSelf(mindId)
      await queryClient.invalidateQueries({ queryKey: key })
    } catch (err) {
      toast.error("Could not start Self verification", { description: err instanceof Error ? err.message : undefined })
    } finally {
      setStarting(false)
    }
  }
  return (
    <Card>
      <h2 className="text-[15px] font-semibold">{name}&apos;s identity</h2>
      {!id ? <Skeleton className="h-20 w-full" /> : (
        <div className="flex flex-col gap-4 text-sm">
          <div className="flex items-start gap-3">
            <BadgeCheckIcon className={cn("mt-0.5 size-4 shrink-0", id.erc8004 ? "text-success" : "text-muted-foreground")} />
            <div className="min-w-0 flex-1">
              <p className="font-medium">ERC-8004 agent {id.erc8004 ? `#${id.erc8004.agentId}` : ""}</p>
              <p className="text-muted-foreground">{id.erc8004 ? <>Held by {name}&apos;s wallet, which you hold. {id.erc8004.url ? <a className="underline" href={id.erc8004.url} target="_blank" rel="noreferrer">View</a> : null}</> : "Not registered yet. It lists " + name + " as an agent held by its wallet."}</p>
              {!id.erc8004 && !readOnly ? (
                owner ? <div className="mt-3"><RegisterIdentity mindId={mindId} mindName={name} wallet={owner} onDone={() => setOwner(null)} /></div>
                  : <Button variant="outline" size="sm" className="mt-2" disabled={opening} onClick={() => void openWallet()}><FingerprintIcon /> {opening ? "Waiting for your passkey…" : "Register now"}</Button>
              ) : null}
            </div>
          </div>
          <div className="flex items-start gap-3">
            <ShieldCheckIcon className={cn("mt-0.5 size-4 shrink-0", id.self?.status === "verified" ? "text-success" : "text-muted-foreground")} />
            <div className="min-w-0 flex-1">
              <p className="font-medium">Self Agent ID {id.self?.agentId ? `#${id.self.agentId}` : ""}</p>
              {id.self?.status === "verified" ? <p className="text-muted-foreground">A real, unique person (you) stands behind {name}, proven with your passport in the Self app. Your wallet holds it; nothing personal is shared.</p>
                : id.self?.status === "pending" && id.self.scanUrl ? (
                  <div className="flex flex-col gap-2">
                    <p className="text-muted-foreground">Scan this with the Self app{id.mockPassport ? " (on testnet, use a mock passport: Settings, Manage ID documents, Generate Mock Document, aged 18 or over and not on the OFAC list)" : ""}.</p>
                    {/* eslint-disable-next-line @next/next/no-img-element -- Self serves the QR code as a PNG */}
                    <img src={id.self.scanUrl} alt="Self registration QR code" className="size-44 rounded-md bg-white p-2" />
                    {id.self.deepLink ? <a className="underline" href={id.self.deepLink}>Open in the Self app</a> : null}
                  </div>
                ) : (
                  <>
                    <p className="text-muted-foreground">{id.self?.status === "failed" ? "The last verification did not finish. " : id.self?.status === "pending" ? "If you scanned the code, it shows here once Self records it. " : ""}Prove a real person stands behind {name}, so services that only serve human-backed agents accept it.</p>
                    {!readOnly && id.selfAvailable ? <Button className="mt-2" variant="outline" size="sm" disabled={starting} onClick={() => void startSelf()}>Verify with Self</Button> : null}
                  </>
                )}
            </div>
          </div>
        </div>
      )}
    </Card>
  )
}

const TONE = {
  sent: { icon: CheckIcon, dot: "bg-success-soft text-success", badge: "success" as const, amount: "text-foreground" },
  blocked: { icon: CircleSlashIcon, dot: "bg-danger-soft text-danger", badge: "destructive" as const, amount: "text-muted-foreground" },
  failed: { icon: XIcon, dot: "bg-muted text-muted-foreground", badge: "neutral" as const, amount: "text-muted-foreground" },
  waiting: { icon: HourglassIcon, dot: "bg-warning-soft text-warning", badge: "warning" as const, amount: "text-foreground" },
}

// "csv" for any tool; "xlsx" for Excel on any locale (a comma CSV opens in one column on a comma-decimal locale, #298).
async function downloadPayments(mindId: string, kind: "csv" | "xlsx") {
  const failed = `Could not download the ${kind === "csv" ? "CSV" : "Excel file"}. Try again.`
  try {
    const res = await fetch(apiUrl(`/minds/${encodeURIComponent(mindId)}/payments.${kind}`), { credentials: "include" })
    if (!res.ok) throw new Error(res.status === 401 ? "Your session ended. Sign in again to download." : failed)
    const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? `hellofugu-payments.${kind}`
    const url = URL.createObjectURL(await res.blob())
    const a = Object.assign(document.createElement("a"), { href: url, download: name })
    a.click()
    URL.revokeObjectURL(url)
  } catch (e) {
    toast.error(e instanceof Error && e.name !== "TypeError" ? e.message : failed)
  }
}

function Activity({ mindId, name }: { mindId: string; name: string }) {
  const info = useChainInfo()
  const { data: payments, isPending, isError } = usePayments(mindId, 50)
  const [filter, setFilter] = useState<ActivityFilter>("all")
  const list = payments ? filterActivity(payments, filter).slice(0, 10) : []
  return (
    <Card>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[15px] font-semibold">Recent activity</h2>
        {payments?.length ? (
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => void downloadPayments(mindId, "csv")}><FileDownIcon className="size-4" /> Download CSV</Button>
            <Button variant="outline" size="sm" onClick={() => void downloadPayments(mindId, "xlsx")}><FileSpreadsheetIcon className="size-4" /> Excel</Button>
          </div>
        ) : null}
      </div>
      {isPending ? <Skeleton className="h-40 w-full" /> : isError ? <p className="text-[13px] text-muted-foreground">Could not load the activity.</p> : !payments?.length ? (
        <div className="flex flex-col items-center gap-2 py-6 text-center">
          <p className="text-[15px] font-semibold">No transactions yet</p>
          <p className="max-w-sm text-sm text-muted-foreground">When {name} pays someone, buys from an agent, or your limits stop a payment, it shows up here.</p>
        </div>
      ) : (
        <>
          <Tabs value={filter} onValueChange={(v) => setFilter(v as ActivityFilter)}>
            <TabsList className="w-full border border-border">
              <TabsTrigger value="all">All</TabsTrigger>
              <TabsTrigger value="sent">Sent</TabsTrigger>
              <TabsTrigger value="blocked">Blocked</TabsTrigger>
            </TabsList>
          </Tabs>
          {list.length === 0 ? <p className="py-4 text-center text-[13px] text-muted-foreground">{filter === "blocked" ? "No blocked payments." : "No payments sent yet."}</p> : (
            <ul className="flex flex-col">
              {list.map((p) => {
                const line = activityLine(p)
                const tone = TONE[line.tone]
                const Icon = tone.icon
                const href = p.explorer ?? (p.txHash && info ? `${info.explorer}/tx/${p.txHash}` : undefined)
                return (
                  <li key={p.paymentId} className="flex items-start gap-3 py-3">
                    <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-full", tone.dot)}><Icon className="size-4" /></span>
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <p className="truncate text-sm font-medium">{line.title}</p>
                      <p className="text-xs text-muted-foreground">{line.note}{href ? <> <a className="underline" href={href} target="_blank" rel="noreferrer">tx</a></> : null}</p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className={cn("text-sm font-semibold", tone.amount)}>{line.amount}</span>
                      <Badge variant={tone.badge}>{line.badge}</Badge>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </>
      )}
    </Card>
  )
}

function Loading() {
  return (
    <div aria-busy="true" className="flex flex-col gap-6 xl:flex-row xl:items-start">
      <div className="flex flex-1 flex-col gap-6">
        <Skeleton className="h-36 w-full rounded-lg" />
        <Skeleton className="h-64 w-full rounded-lg" />
      </div>
      <Skeleton className="h-48 w-full rounded-lg xl:w-[380px]" />
    </div>
  )
}
