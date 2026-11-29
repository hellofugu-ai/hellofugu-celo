"use client"

import { useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import { toast } from "sonner"
import { erc20Abi, type Address, type Hex } from "viem"
import { useBalance, useReadContract } from "wagmi"
import { sendTransaction, waitForTransactionReceipt, writeContract } from "wagmi/actions"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { fromUnits, toUnits } from "@/lib/amount"
import { formatPaymentAmount, shortAddress } from "@/lib/format"
import { useChainInfo } from "@/providers/WalletProvider"
import { useSession } from "@/modules/auth/hooks/useSession"
import { LogoSelect } from "@/modules/credits/components/LogoSelect"
import { useOwnerWrite } from "@/modules/credits/components/TopUpPanel"

type Asset = { symbol: string; token: Address | null; decimals: number; logo: string }

const tokenLogo = (symbol: string) => (symbol === "CELO" ? "/logos/chains/celo.svg" : `/logos/tokens/${symbol.toLowerCase().replace("₮", "t")}.svg`)

/** The assets the owner can send to the Mind's wallet: the native coin (through its ERC-20 where the chain has one) and the dollar stablecoins. */
export function useFundAssets(): Asset[] {
  const info = useChainInfo()
  if (!info) return []
  const usd = info.stablecoins.filter((s) => s.currency === "USD")
  return [
    { symbol: info.nativeSymbol, token: info.nativeToken, decimals: 18, logo: tokenLogo(info.nativeSymbol) },
    ...usd.map((s) => ({ symbol: s.symbol, token: s.address, decimals: s.decimals, logo: tokenLogo(s.symbol) })),
  ]
}

/**
 * "Send from your wallet" (Axel, 29 Nov 2026: so owners don't copy the address and send by hand): one transfer from the
 * wallet the owner signed in with to the Mind's Altana wallet. Every asset goes through an ERC-20 `transfer` carrying
 * the attribution suffix; CELO too, through its token interface (`nativeToken`), because an Altana EIP-7702 account
 * reverts a plain native transfer that carries data (checked on Celo Sepolia, 29 Nov). A chain without such an
 * interface gets a plain native transfer without data.
 */
export function FundFromWallet({
  to,
  defaultSymbol,
  defaultAmount,
  onSent,
}: {
  to: Address
  defaultSymbol?: string
  defaultAmount?: string
  onSent?: () => void
}) {
  const info = useChainInfo()
  const session = useSession().data
  const assets = useFundAssets()
  const queryClient = useQueryClient()
  const owner = useOwnerWrite()
  const [symbol, setSymbol] = useState(defaultSymbol ?? assets[0]?.symbol ?? "")
  const [amount, setAmount] = useState(defaultAmount ?? "")
  const [busy, setBusy] = useState(false)
  const asset = assets.find((a) => a.symbol === symbol) ?? assets[0]
  const from = session?.address as Address | undefined

  const native = useBalance({ address: from, query: { enabled: Boolean(from && asset && !asset.token), refetchInterval: 8000 } })
  const token = useReadContract({ address: asset?.token ?? undefined, abi: erc20Abi, functionName: "balanceOf", args: from ? [from] : undefined, query: { enabled: Boolean(from && asset?.token), refetchInterval: 8000 } })
  const held = asset?.token ? token.data : native.data?.value
  const units = asset ? toUnits(amount, asset.decimals) : null
  const tooMuch = units !== null && held !== undefined && units > held
  const dataSuffix = (info?.attribution.dataSuffix ?? undefined) as Hex | undefined

  if (!info || !asset || !from) return null

  const send = async () => {
    if (!units || units <= BigInt(0)) return
    setBusy(true)
    try {
      const { config, account } = await owner()
      const hash = asset.token
        ? await writeContract(config, { address: asset.token, abi: erc20Abi, functionName: "transfer", args: [to, units], account, dataSuffix })
        : await sendTransaction(config, { to, value: units, account })
      const receipt = await waitForTransactionReceipt(config, { hash })
      if (receipt.status !== "success") throw new Error("The transfer failed on chain.")
      await queryClient.invalidateQueries()
      toast.success("Funds sent", { description: `${formatPaymentAmount(amount)} ${asset.symbol} to ${shortAddress(to)}.` })
      onSent?.()
    } catch (err) {
      const m = err instanceof Error ? err.message.split("\n")[0] : ""
      toast.error("Could not send the funds", { description: /rejected|denied/i.test(m) ? "You declined it in the wallet. Nothing was sent." : m.slice(0, 160) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border p-4">
      <p className="text-sm font-medium">Send from your wallet</p>
      <div className="grid gap-2 sm:grid-cols-[1fr_140px]">
        <LogoSelect aria-label="Asset to send" value={asset.symbol} onChange={setSymbol} options={assets.map((a) => ({ value: a.symbol, label: a.symbol, logo: a.logo }))} />
        <Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" aria-label={`Amount of ${asset.symbol}`} />
      </div>
      <p className="text-xs text-muted-foreground">
        From <span className="font-mono">{shortAddress(from)}</span>
        {held !== undefined ? `, which holds ${formatPaymentAmount(fromUnits(held, asset.decimals))} ${asset.symbol}` : ""}.
        {tooMuch ? " That is more than it holds." : ""}
      </p>
      <Button disabled={busy || !units || units <= BigInt(0) || tooMuch} onClick={() => void send()}>
        {busy ? "Confirm in your wallet…" : `Send ${amount || "0"} ${asset.symbol} to ${shortAddress(to)}`}
      </Button>
    </div>
  )
}
