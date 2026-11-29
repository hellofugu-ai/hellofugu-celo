"use client"

import { useQuery, useQueryClient } from "@tanstack/react-query"
import { CoinsIcon, ExternalLinkIcon } from "lucide-react"
import { useState, type ReactNode } from "react"
import { toast } from "sonner"
import { erc20Abi, type Address, type Hex } from "viem"
import { useAccount, useConfig, useReadContract } from "wagmi"
import { connect, waitForTransactionReceipt, writeContract } from "wagmi/actions"
import { injected } from "wagmi/connectors"
import { cn } from "cn"
import { ErrorRetry } from "@/components/elements/ErrorRetry"
import { PageTitle } from "@/components/elements/PageTitle"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { fromUnits, toUnits } from "@/lib/amount"
import { creditTokensOf } from "@/lib/chain"
import { formatAmount, shortAddress, shortWhen, clockTime } from "@/lib/format"
import { useChainInfo } from "@/providers/WalletProvider"
import { useIsTryOut, useSession } from "@/modules/auth/hooks/useSession"
import { creditsApi } from "@/modules/wallet/api"
import { CREDITS_ABI, TopUpPanel, useOwnerWrite } from "@/modules/credits/components/TopUpPanel"
import { useCredits } from "@/modules/credits/components/TopUpDialog"

/**
 * Credits (pay as you go, the OpenRouter model): every reply costs what its tokens cost on NEAR AI's private-TEE
 * models, plus HelloFugu's markup, taken from prepaid credits on chain. The owner tops up with a dollar stablecoin
 * from their own wallet (approve + Credits.deposit, both tagged for Celo attribution), sets their own daily cap, and
 * sees each charge with its model and tokens.
 */
export function CreditsScreen() {
  const info = useChainInfo()
  const demo = useIsTryOut()
  const credits = useQuery({ queryKey: ["credits"], queryFn: creditsApi.get, refetchInterval: 15_000 })
  const free = useCredits().data
  const history = useQuery({ queryKey: ["credits", "history"], queryFn: () => creditsApi.history(30), refetchInterval: 15_000, enabled: !demo })

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-4 md:p-6 xl:p-8">
      <PageTitle title="Credits" description="Pay as you go. Each reply costs what its tokens cost on the model it ran on, taken from your prepaid credits." />
      {demo ? (
        <Card><p className="text-sm text-muted-foreground">Guest sessions run on HelloFugu&apos;s own credit. Connect a wallet to top up and pay for your own Minds.</p></Card>
      ) : credits.isPending || !info ? (
        <Skeleton className="h-48 w-full rounded-lg" />
      ) : credits.isError || !credits.data ? (
        <Card><ErrorRetry message="Could not read your credits. Please try again later." onRetry={() => void credits.refetch()} /></Card>
      ) : (
        <div className="flex flex-col gap-6 xl:flex-row xl:items-start">
          <div className="flex min-w-0 flex-1 flex-col gap-6">
            <Card>
              <div className="flex flex-wrap items-end gap-8">
                <div className="flex flex-col">
                  <span className="text-[40px] font-medium tracking-tight">${formatAmount(credits.data.balanceUsd)}</span>
                  <span className="text-xs text-muted-foreground">credits left{Number(credits.data.pendingUsd) > 0 ? `, $${credits.data.pendingUsd} being charged` : ""}</span>
                </div>
                {free ? (
                  <div className="flex flex-col">
                    <span className="text-xl font-medium">{free.freePromptsLeft} of {free.freePrompts}</span>
                    <span className="text-xs text-muted-foreground">free prompts left</span>
                  </div>
                ) : null}
                <div className="flex flex-col">
                  <span className="text-xl font-medium">${formatAmount(credits.data.remainingTodayUsd)}</span>
                  <span className="text-xs text-muted-foreground">left today of your ${formatAmount(credits.data.dailyCapUsd)} daily cap</span>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Prices follow NEAR AI Cloud&apos;s per-model rates (private TEE models), plus {credits.data.markupPercent}%. A reply needs at least ${credits.data.minRunUsd} left. Credits are held by the{" "}
                <a className="underline" href={`${info.explorer}/address/${credits.data.contract}`} target="_blank" rel="noreferrer">Credits contract</a> on {info.name} for {shortAddress(credits.data.account)}; unused credits can be withdrawn.
              </p>
            </Card>
            <History loading={history.isPending} data={history.data} />
          </div>
          <aside className="flex flex-col gap-6 xl:w-[380px] xl:shrink-0">
            <Card><TopUpPanel account={credits.data.account as Address} contract={credits.data.contract as Address} /></Card>
            <DailyCap contract={credits.data.contract as Address} current={credits.data.dailyCapUsd} own={credits.data.ownDailyCap} />
          </aside>
        </div>
      )}
    </div>
  )
}

function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cn("flex flex-col gap-4 rounded-lg border border-border bg-surface p-5", className)}>{children}</section>
}

function DailyCap({ contract, current, own }: { contract: Address; current: string; own: boolean }) {
  const queryClient = useQueryClient()
  const owner = useOwnerWrite()
  const info = useChainInfo()!
  const [cap, setCap] = useState(current)
  const [busy, setBusy] = useState(false)
  const save = async (value: string) => {
    const micro = value === "" ? BigInt(0) : toUnits(value, 6)
    if (micro === null) return
    setBusy(true)
    try {
      const { config, account } = await owner()
      const hash = await writeContract(config, { address: contract, abi: CREDITS_ABI, functionName: "setDailyCap", args: [micro], account, dataSuffix: (info.attribution.dataSuffix ?? undefined) as Hex | undefined })
      await waitForTransactionReceipt(config, { hash })
      await queryClient.invalidateQueries({ queryKey: ["credits"] })
      toast.success("Daily cap saved")
    } catch (err) {
      toast.error("Could not save the cap", { description: err instanceof Error ? err.message.split("\n")[0].slice(0, 160) : undefined })
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card>
      <h2 className="text-[15px] font-semibold">Daily cap</h2>
      <p className="text-sm text-muted-foreground">The most your Minds may spend on replies in one UTC day. The contract refuses any charge past it.{own ? "" : " You are on the default cap."}</p>
      <div className="flex items-center gap-2"><span>$</span><Input inputMode="decimal" className="w-32" value={cap} onChange={(e) => setCap(e.target.value)} aria-label="Daily cap in USD" /></div>
      <div className="flex gap-2">
        <Button size="sm" disabled={busy} onClick={() => void save(cap)}>Save</Button>
        {own ? <Button size="sm" variant="ghost" disabled={busy} onClick={() => void save("")}>Use the default</Button> : null}
      </div>
    </Card>
  )
}

function History({ loading, data }: { loading: boolean; data: Awaited<ReturnType<typeof creditsApi.history>> | undefined }) {
  const [tab, setTab] = useState<"charges" | "topups">("charges")
  return (
    <Card>
      <div className="flex items-center justify-between">
        <h2 className="text-[15px] font-semibold">History</h2>
        <div className="flex gap-1">
          <Button size="sm" variant={tab === "charges" ? "secondary" : "ghost"} onClick={() => setTab("charges")}>Replies</Button>
          <Button size="sm" variant={tab === "topups" ? "secondary" : "ghost"} onClick={() => setTab("topups")}>Top-ups</Button>
        </div>
      </div>
      {loading ? <Skeleton className="h-32 w-full" /> : tab === "charges" ? (
        !data?.charges.length ? <p className="text-sm text-muted-foreground">No charges yet. Each reply shows here with its model, tokens and cost.</p> : (
          <ul className="flex flex-col divide-y divide-border">
            {data.charges.map((c) => (
              <li key={`${c.runId}${c.at}`} className="flex items-center gap-3 py-2.5 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{c.model ?? "Reply"}</p>
                  <p className="text-xs text-muted-foreground">{shortWhen(c.at)}, {clockTime(c.at)}{c.usage?.totalTokens ? `, ${c.usage.inputTokens ?? 0} in / ${c.usage.outputTokens ?? 0} out tokens` : ""}</p>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <span className="font-semibold">{c.free ? "Free" : `−$${c.chargedUsd}`}</span>
                  {c.explorer ? <a className="inline-flex items-center gap-1 text-xs underline" href={c.explorer} target="_blank" rel="noreferrer">charged <ExternalLinkIcon className="size-3" /></a> : <Badge variant={c.status === "failed" ? "warning" : "neutral"}>{c.status === "pending" ? "charging" : c.status === "failed" ? "retrying" : c.free ? "free prompt" : c.status}</Badge>}
                </div>
              </li>
            ))}
          </ul>
        )
      ) : !data?.topups.length ? <p className="text-sm text-muted-foreground">No top-ups yet.</p> : (
        <ul className="flex flex-col divide-y divide-border">
          {data.topups.map((t) => (
            <li key={t.txHash} className="flex items-center gap-3 py-2.5 text-sm">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{t.amount} {t.token}{t.source === "x402" ? " (x402)" : ""}</p>
                <p className="text-xs text-muted-foreground">{shortWhen(t.at)}, {clockTime(t.at)}</p>
              </div>
              <a className="inline-flex items-center gap-1 font-semibold" href={t.explorer} target="_blank" rel="noreferrer">+${t.creditsUsd} <ExternalLinkIcon className="size-3" /></a>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
