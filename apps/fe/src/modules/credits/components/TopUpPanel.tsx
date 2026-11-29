"use client"

import { useQueryClient } from "@tanstack/react-query"
import { CoinsIcon } from "lucide-react"
import { useState } from "react"
import { toast } from "sonner"
import { erc20Abi, type Address, type Hex } from "viem"
import { useAccount, useConfig, useReadContract } from "wagmi"
import { connect, getAccount, waitForTransactionReceipt, writeContract } from "wagmi/actions"
import { injected } from "wagmi/connectors"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { fromUnits, toUnits } from "@/lib/amount"
import { creditTokensOf } from "@/lib/chain"
import { formatAmount, shortAddress } from "@/lib/format"
import { useChainInfo } from "@/providers/WalletProvider"
import { useSession } from "@/modules/auth/hooks/useSession"
import { creditsApi } from "@/modules/wallet/api"

// The Credits contract, only what top-ups and the daily cap call.
export const CREDITS_ABI = [
  { type: "function", name: "deposit", stateMutability: "nonpayable", inputs: [{ name: "token", type: "address" }, { name: "amount", type: "uint256" }, { name: "account", type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "setDailyCap", stateMutability: "nonpayable", inputs: [{ name: "cap", type: "uint256" }], outputs: [] },
] as const

// Networks people will be able to top up from. Only the active chain (from GET /v1/chain) works today; the rest are
// shown so owners know they are coming. Adding one is a chains/chains.json entry plus a Credits deployment there.
const SOON = ["Base", "Arbitrum", "Optimism", "Polygon", "BNB Chain"]
const PICKS = ["1", "5", "10", "25"]

/** Sends a tx from the owner's own wallet, connected to the account they signed in with. */
export function useOwnerWrite() {
  const config = useConfig()
  const { address } = useAccount()
  const session = useSession().data
  return async () => {
    if (!address) await connect(config, { connector: injected() })
    const acct = getAccount(config).address
    if (!acct || acct.toLowerCase() !== session?.address.toLowerCase()) throw new Error(`Switch your wallet to ${session ? shortAddress(session.address) : "the account you signed in with"} first.`)
    return { config, account: acct }
  }
}

/**
 * Top up credits: pick the network (the active chain; others marked Coming soon), the asset (USDC or USD₮), and an
 * amount; two signatures from the owner's wallet (approve, then Credits.deposit), both tagged for Celo attribution.
 */
export function TopUpPanel({ account, contract, onDone, compact = false }: { account: Address; contract: Address; onDone?: () => void; compact?: boolean }) {
  const info = useChainInfo()!
  const queryClient = useQueryClient()
  const tokens = creditTokensOf(info)
  const [symbol, setSymbol] = useState(tokens.find((t) => t.symbol === "USDC")?.symbol ?? tokens[0]?.symbol ?? "USDC")
  const [amount, setAmount] = useState("5")
  const [step, setStep] = useState<"idle" | "approve" | "deposit" | "record">("idle")
  const owner = useOwnerWrite()
  const token = tokens.find((t) => t.symbol === symbol)
  const balance = useReadContract({ address: token?.address, abi: erc20Abi, functionName: "balanceOf", args: [account], query: { enabled: Boolean(token), refetchInterval: 10_000 } })
  const units = token ? toUnits(amount, token.decimals) : null
  const dataSuffix = (info.attribution.dataSuffix ?? undefined) as Hex | undefined

  const run = async () => {
    if (!token || !units || units <= BigInt(0)) return
    try {
      const { config, account: from } = await owner()
      setStep("approve")
      const approve = await writeContract(config, { address: token.address, abi: erc20Abi, functionName: "approve", args: [contract, units], account: from, dataSuffix })
      await waitForTransactionReceipt(config, { hash: approve })
      setStep("deposit")
      const dep = await writeContract(config, { address: contract, abi: CREDITS_ABI, functionName: "deposit", args: [token.address, units, account], account: from, dataSuffix })
      await waitForTransactionReceipt(config, { hash: dep })
      setStep("record")
      const t = await creditsApi.recordTopup(dep)
      await queryClient.invalidateQueries({ queryKey: ["credits"] })
      toast.success("Credits added", { description: `$${t.creditsUsd} from ${t.amount} ${t.token}.` })
      onDone?.()
    } catch (err) {
      const m = err instanceof Error ? err.message.split("\n")[0] : ""
      toast.error("Top-up did not go through", { description: /rejected|denied/i.test(m) ? "You declined it in the wallet. Nothing was sent." : m.slice(0, 160) })
    } finally {
      setStep("idle")
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {!compact ? <h2 className="flex items-center gap-2 text-[15px] font-semibold"><CoinsIcon className="size-4" /> Top up</h2> : null}

      <div className="flex flex-col gap-2">
        <p className="text-xs font-medium text-muted-foreground">Network</p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="default" aria-pressed="true">{info.name}</Button>
          {SOON.map((n) => (
            <Button key={n} size="sm" variant="outline" disabled aria-disabled="true" title={`${n}: coming soon`} className="gap-1.5">
              {n}<span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">Coming soon</span>
            </Button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <p className="text-xs font-medium text-muted-foreground">Asset</p>
        <div className="flex gap-2">
          {tokens.map((t) => (
            <Button key={t.symbol} size="sm" variant={t.symbol === symbol ? "default" : "outline"} aria-pressed={t.symbol === symbol} onClick={() => setSymbol(t.symbol)}>{t.symbol}</Button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <p className="text-xs font-medium text-muted-foreground">Amount</p>
        <div className="flex flex-wrap gap-2">
          {PICKS.map((p) => <Button key={p} size="sm" variant={p === amount ? "secondary" : "ghost"} onClick={() => setAmount(p)}>${p}</Button>)}
        </div>
        <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} aria-label="Amount in dollars" />
        <p className={cn("text-xs text-muted-foreground")}>Your {symbol} on {info.name}: {balance.data !== undefined && token ? formatAmount(fromUnits(balance.data, token.decimals)) : "…"}{info.testnet ? ". Test tokens have no value." : ""}</p>
      </div>

      <Button disabled={step !== "idle" || !units || units <= BigInt(0)} onClick={() => void run()}>
        {step === "approve" ? "Approve in your wallet…" : step === "deposit" ? "Confirm the deposit…" : step === "record" ? "Adding credits…" : `Add $${amount || "0"} in ${symbol}`}
      </Button>
      <p className="text-xs text-muted-foreground">Two signatures: allow the Credits contract to take this amount, then deposit it. Unused credits can be withdrawn.</p>
    </div>
  )
}
