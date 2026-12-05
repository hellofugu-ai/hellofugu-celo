"use client"

import { useQuery, useQueryClient } from "@tanstack/react-query"
import { CoinsIcon } from "lucide-react"
import { useState, type ReactNode } from "react"
import { toast } from "sonner"
import { erc20Abi, type Address, type Hex } from "viem"
import { useAccount, useConfig, useReadContract } from "wagmi"
import { connect, waitForTransactionReceipt, writeContract } from "wagmi/actions"
import { injected } from "wagmi/connectors"
import { cn } from "cn"
import { ErrorRetry } from "@/components/elements/ErrorRetry"
import { Spinner } from "@/components/elements/Spinner"
import { RollingAmount } from "@/components/elements/RollingAmount"
import { PageTitle } from "@/components/elements/PageTitle"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { fromUnits, toUnits } from "@/lib/amount"
import { creditTokensOf } from "@/lib/chain"
import { formatAmount, formatPaymentAmount, shortWhen, clockTime } from "@/lib/format"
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
            <Balance
              balanceUsd={credits.data.balanceUsd}
              pendingUsd={credits.data.pendingUsd}
              remainingTodayUsd={credits.data.remainingTodayUsd}
              dailyCapUsd={credits.data.dailyCapUsd}
              markupPercent={credits.data.markupPercent}
              free={free ? { left: free.freePromptsLeft, total: free.freePrompts } : null}
              contractUrl={`${info.explorer}/address/${credits.data.contract}`}
              network={info.name}
            />
            <History loading={history.isPending} data={history.data} />
          </div>
          <aside className="flex flex-col gap-6 xl:w-[380px] xl:shrink-0">
            <Card id="top-up"><TopUpPanel account={credits.data.account as Address} contract={credits.data.contract as Address} /></Card>
            <DailyCap contract={credits.data.contract as Address} current={credits.data.dailyCapUsd} own={credits.data.ownDailyCap} />
          </aside>
        </div>
      )}
    </div>
  )
}

function Card({ children, className, id }: { children: ReactNode; className?: string; id?: string }) {
  return <section id={id} className={cn("flex scroll-mt-6 flex-col gap-4 rounded-lg border border-border bg-surface p-5", className)}>{children}</section>
}

const TICKS = 20

/**
 * The balance card (Ancung, 5 Dec 2026: the three numbers side by side, each a different size, read untidy). One
 * number leads; free prompts and today's spending are label and value rows, today's spending also as 20 ticks, each a
 * twentieth of the daily cap (any spending lights the first). Top up credits shows only below 1280 px, where the Top
 * up card is not beside this one.
 */
function Balance({ balanceUsd, pendingUsd, remainingTodayUsd, dailyCapUsd, markupPercent, free, contractUrl, network }: {
  balanceUsd: string
  pendingUsd: string
  remainingTodayUsd: string
  dailyCapUsd: string
  markupPercent: number | string
  free: { left: number; total: number } | null
  contractUrl: string
  network: string
}) {
  const cap = toUnits(dailyCapUsd, 6) ?? BigInt(0)
  const left = toUnits(remainingTodayUsd, 6) ?? BigInt(0)
  const spent = cap > left ? cap - left : BigInt(0)
  const capReached = cap > BigInt(0) && left <= BigInt(0)
  const lit = spent > BigInt(0) && cap > BigInt(0) ? Math.max(1, Math.round((Number(spent) / Number(cap)) * TICKS)) : 0
  // What can still be spent, as the backend counts it: the contract's balance less the charges not yet sent on chain
  // (they go together at $0.05 or after an hour). Up to four decimals, so a reply's fraction of a cent shows (Ancung,
  // 5 Dec 2026: $3.00 after a paid reply read as if nothing was taken).
  const balance = toUnits(balanceUsd, 6) ?? BigInt(0)
  const pending = toUnits(pendingUsd, 6) ?? BigInt(0)
  const spendable = balance > pending ? balance - pending : BigInt(0)
  const spentText = `$${formatAmount(fromUnits(spent, 6))} of $${formatAmount(dailyCapUsd)}`
  return (
    <Card>
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="flex flex-col">
          <span className="text-sm text-muted-foreground">Credits left</span>
          <RollingAmount className="text-[40px] leading-tight font-medium tracking-tight" text={`$${formatPaymentAmount(fromUnits(spendable, 6))}`} />
          {pending > BigInt(0) ? <span className="mt-1 text-sm text-muted-foreground">${pendingUsd} waiting to be charged on chain</span> : null}
        </div>
        <Button className="w-full md:w-auto xl:hidden" nativeButton={false} render={<a href="#top-up" />}>Top up credits</Button>
      </div>
      <div className="flex flex-col">
        {free ? (
          <div className="flex min-h-[34px] items-center justify-between gap-4">
            <span className="text-sm text-muted-foreground">Free prompts</span>
            <span className="text-right text-sm font-medium tabular-nums">
              {free.left > 0 ? <>{free.left} left <span className="font-normal text-muted-foreground">of {free.total}</span></> : <>Used up <span className="font-normal text-muted-foreground">({free.total} of {free.total})</span></>}
            </span>
          </div>
        ) : null}
        <div className="flex min-h-[34px] items-center justify-between gap-4">
          <span className="text-sm text-muted-foreground">Spent today</span>
          <span className={cn("text-right text-sm font-medium tabular-nums", capReached && "text-warning")}>
            ${formatAmount(fromUnits(spent, 6))} <span className="font-normal text-muted-foreground">of ${formatAmount(dailyCapUsd)}</span>
          </span>
        </div>
        <div className="mt-2 grid grid-cols-20 gap-[3px]" role="img" aria-label={`${spentText} daily cap spent`}>
          {Array.from({ length: TICKS }, (_, i) => (
            <span key={i} className={cn("h-2.5 rounded-[3px] transition-colors duration-300 motion-reduce:transition-none", i < lit ? (capReached ? "bg-warning" : "bg-primary") : "bg-muted")} />
          ))}
        </div>
      </div>
      {capReached ? <p className="text-sm text-warning">Today&apos;s cap is reached. Raise it in Daily cap, or replies continue tomorrow.</p> : null}
      <p className="text-sm text-muted-foreground">
        Each reply costs NEAR AI Cloud&apos;s rate for its model, plus {markupPercent}%. Your credits sit in the{" "}
        <a className="underline" href={contractUrl} target="_blank" rel="noreferrer">Credits contract</a> on {network}, and you can withdraw what is left at any time.
      </p>
    </Card>
  )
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
      {/* Full width, the $ inside the field (Ancung, 5 Dec 2026: a short field and a small button looked lost in the card). */}
      <div className="relative">
        <span className="pointer-events-none absolute inset-y-0 left-4 flex items-center text-muted-foreground">$</span>
        <Input inputMode="decimal" className="w-full pl-8 tabular-nums" value={cap} onChange={(e) => setCap(e.target.value)} aria-label="Daily cap in USD" />
      </div>
      <div className="flex flex-col gap-2">
        <Button className="w-full" disabled={busy} onClick={() => void save(cap)}>{busy ? <Spinner /> : null} Save the cap</Button>
        {own ? <Button className="w-full" variant="ghost" disabled={busy} onClick={() => void save("")}>Use the default</Button> : null}
      </div>
    </Card>
  )
}

/**
 * A history row's right side: the amount, and under it either a link to the transaction or what happens next. Plain
 * words, no badges and no link icon (Ancung, 5 Dec 2026: "Free" over "free prompt" said it twice, "queued" said
 * nothing, and the icon beside a top-up looked out of place).
 */
function RowEnd({ amount, href, note, warn = false }: { amount: string; href?: string; note?: string; warn?: boolean }) {
  return (
    <div className="flex shrink-0 flex-col items-end gap-0.5 text-right">
      <span className="font-semibold tabular-nums">{amount}</span>
      {href ? (
        <a className="rounded-sm text-xs text-muted-foreground underline-offset-2 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-focus" href={href} target="_blank" rel="noreferrer">
          View on explorer
        </a>
      ) : note ? (
        <span className={cn("text-xs", warn ? "text-warning" : "text-muted-foreground")}>{note}</span>
      ) : null}
    </div>
  )
}

function History({ loading, data }: { loading: boolean; data: Awaited<ReturnType<typeof creditsApi.history>> | undefined }) {
  const [tab, setTab] = useState<"charges" | "topups">("charges")
  return (
    <Card>
      <div className="flex items-center justify-between">
        <h2 className="text-[15px] font-semibold">History</h2>
        <Tabs value={tab} onValueChange={(v) => setTab(v as "charges" | "topups")}>
          <TabsList aria-label="History">
            <TabsTrigger value="charges">Replies</TabsTrigger>
            <TabsTrigger value="topups">Top-ups</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      {loading ? <Skeleton className="h-32 w-full" /> : tab === "charges" ? (
        !data?.charges.length ? <p className="text-sm text-muted-foreground">No charges yet. Each reply shows here with its model, tokens and cost.</p> : (
          <ul className="flex flex-col gap-1">
            {data.charges.map((c) => (
              <li key={`${c.runId}${c.at}`} className="flex items-center gap-3 py-2.5 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{c.model ?? "Reply"}</p>
                  <p className="text-xs text-muted-foreground">{shortWhen(c.at)}, {clockTime(c.at)}{c.usage?.totalTokens ? `, ${c.usage.inputTokens ?? 0} in / ${c.usage.outputTokens ?? 0} out tokens` : ""}</p>
                </div>
                <RowEnd
                  amount={c.free ? "Free prompt" : `−$${c.chargedUsd}`}
                  href={c.free ? undefined : c.explorer}
                  // "pending": the backend sends small charges on chain together, once they add up to $0.05 or the
                  // oldest is an hour old (apps/be settleMinCredits, settleMaxAgeMinutes).
                  note={c.free || c.explorer ? undefined : c.status === "failed" ? "Retrying the charge" : c.status === "pending" ? "Charged within the hour" : undefined}
                  warn={!c.free && c.status === "failed"}
                />
              </li>
            ))}
          </ul>
        )
      ) : !data?.topups.length ? <p className="text-sm text-muted-foreground">No top-ups yet.</p> : (
        <ul className="flex flex-col gap-1">
          {data.topups.map((t) => (
            <li key={t.txHash} className="flex items-center gap-3 py-2.5 text-sm">
              <div className="min-w-0 flex-1">
                <p className="font-medium">{t.amount} {t.token}{t.source === "x402" ? " (x402)" : ""}</p>
                <p className="text-xs text-muted-foreground">{shortWhen(t.at)}, {clockTime(t.at)}</p>
              </div>
              <RowEnd amount={`+$${formatAmount(t.creditsUsd)}`} href={t.explorer} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
