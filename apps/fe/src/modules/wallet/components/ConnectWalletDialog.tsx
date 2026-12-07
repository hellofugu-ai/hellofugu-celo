"use client"

import { useQuery, useQueryClient } from "@tanstack/react-query"
import { CheckIcon, FingerprintIcon, KeyRoundIcon, PlusIcon, XIcon } from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import type { Address } from "viem"
import { erc20Abi } from "viem"
import { useBalance, useReadContracts } from "wagmi"
import { shortAddress } from "@/lib/format"
import { FundFromWallet } from "@/modules/wallet/components/FundFromWallet"
import { Logo } from "@/modules/credits/components/LogoSelect"
import { grantNeeds, padded, quoteComplete } from "@/modules/wallet/data/grantNeeds"
import { CopyButton } from "@/components/elements/CopyButton"
import { ResponsiveDialog } from "@/components/elements/ResponsiveDialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { fromUnits, toUnits } from "@/lib/amount"
import { mindKeys } from "@/lib/queryKeys"
import { useChainInfo } from "@/providers/WalletProvider"
import { createPasskeyWallet, forgetWalletMadeHere, walletsMadeHere, grantMindSession, quoteGrant, recoverPasskeyWallet, rememberOwnerPasskey, type GrantInput, type PasskeyWallet } from "@/modules/wallet/altana"
import { RegisterIdentity } from "@/modules/wallet/components/RegisterIdentity"
import { SetupStepper, type SetupStep } from "@/modules/wallet/components/SetupStepper"
import { Spinner } from "@/components/elements/Spinner"
import { identityApi, walletApi } from "@/modules/wallet/api"

type Step = "start" | "fund" | "limits" | "working" | "identity" | "done"

const ZERO = "0x0000000000000000000000000000000000000000"

// The dialog's inner steps on the four-step stepper ("working" is the grant itself, still Limits).
const STEPPER: Record<Step, SetupStep> = { start: "wallet", fund: "funds", limits: "limits", working: "limits", identity: "identity", done: "done" }

type Limit = { token: Address; symbol: string; decimals: number; on: boolean; amount: string; added?: boolean }
const assetLogo = (symbol: string) => (symbol === "CELO" ? "/logos/chains/celo.svg" : `/logos/tokens/${symbol.toLowerCase().replace("₮", "t")}.svg`)

/** Plain words for the SDK's and the browser's errors; the details stay out of the owner's way. */
function why(err: unknown): string {
  const m = err instanceof Error ? err.message : String(err)
  if (/NotAllowedError|cancel|abort/i.test(m)) return "The passkey prompt was closed. Nothing was changed."
  // 5 Dec 2026: the first try in Chrome showed the browser's raw "Failed to create credential." (the second worked).
  if (/Failed to create credential|NotSupportedError|InvalidStateError/i.test(m)) return "The passkey could not be made on this device. Check that your browser or password manager can save passkeys, then try again. No wallet was made."
  if (/relay fee/i.test(m)) return "The wallet needs a little USDC or USDT for Altana's relay fee. Go Back and send some from your wallet."
  // The SDK's own words name what is short and by how much ("needs about 0.37 S-CELO, you have 0.20"): keep them.
  if (/^Not enough/i.test(m)) return `${m.split("\n")[0].slice(0, 220)} Go Back to add it.`
  if (/insufficient|deficit|funds/i.test(m)) return `The wallet doesn't hold enough for the fees yet (${m.split("\n")[0].slice(0, 140)}). Go Back to see what is missing.`
  if (/NOT_ACTIVATED_ELSEWHERE/.test(m)) {
    const a = m.match(/0x[0-9a-fA-F]{40}/)?.[0]
    return `The passkey you picked belongs to wallet ${a ? shortAddress(a) : "another wallet"}, which was never activated and isn't saved in this browser, so it can't be picked up. If you made a wallet here, continue with it below; otherwise create a new one. Anything sent to the old address is still there.`
  }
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
  // Daily spend caps the owner picks (Axel, 29 Nov 2026: a switch per asset and "Add asset", not only USDT and USDC).
  // Starts from the backend's recommendation; null until it arrives.
  const [limits, setLimits] = useState<Limit[] | null>(null)
  const [days, setDays] = useState("30")
  const [register, setRegister] = useState(Boolean(info?.testnet))
  const [status, setStatus] = useState("")
  // Wallets made in this browser and not granted yet: continue with one without picking its passkey from a list where
  // every one has the same name (the passkey is asked for at the grant).
  const [madeHere, setMadeHere] = useState<PasskeyWallet[]>([])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read localStorage when the dialog opens
    if (open && info) setMadeHere(walletsMadeHere(info).slice(0, 3))
  }, [open, info])

  const recommended = useQuery({ queryKey: [...mindKeys.wallet(mindId), "permissions"], queryFn: () => walletApi.permissions(mindId), enabled: open })
  const balance = useBalance({ address: wallet?.address as Address | undefined, query: { enabled: Boolean(wallet), refetchInterval: 4000 } })
  // Altana's relay takes its fee in a dollar stablecoin the wallet holds, not in CELO (seen 29 Nov: a grant refused
  // with "holds none of the tokens it could pay the relay fee with"). So the wallet needs a little of one too.
  const feeTokens = info ? info.stablecoins.filter((t) => t.currency === "USD") : []
  const feeBalances = useReadContracts({
    contracts: feeTokens.map((t) => ({ address: t.address, abi: erc20Abi, functionName: "balanceOf" as const, args: [wallet?.address as Address] })),
    query: { enabled: Boolean(wallet && feeTokens.length), refetchInterval: 4000 },
  })
  // Before a quote names the fee token: at least $0.05 of one of them (a relay fee on Celo is a fraction of a cent to a
  // few cents). Once it does, see `feeOk` below.
  const feeHeuristic = feeTokens.length === 0 || feeTokens.some((t, i) => {
    const v = feeBalances.data?.[i]?.result
    return typeof v === "bigint" && v >= BigInt(5) * BigInt(10) ** BigInt(Math.max(0, t.decimals - 2))
  })
  const feeHeld = feeTokens.map((t, i) => ({ symbol: t.symbol, amount: typeof feeBalances.data?.[i]?.result === "bigint" ? fromUnits(feeBalances.data[i].result as bigint, t.decimals) : null }))
  const feeHeldUnits = (symbol: string) => {
    const i = feeTokens.findIndex((t) => t.symbol === symbol)
    const v = i >= 0 ? feeBalances.data?.[i]?.result : undefined
    return typeof v === "bigint" ? v : null
  }
  const feeSymbol = feeTokens.find((t) => t.symbol === "USDC")?.symbol ?? feeTokens[0]?.symbol ?? "USDC"

  // Every asset the owner may cap: the chain's stablecoins, and the native coin through its ERC-20 where there is one.
  const assets = useMemo(() => {
    if (!info) return [] as { token: Address; symbol: string; decimals: number }[]
    const list = info.stablecoins.map((t) => ({ token: t.address, symbol: t.symbol, decimals: t.decimals }))
    return info.nativeToken ? [...list, { token: info.nativeToken, symbol: info.nativeSymbol, decimals: 18 }] : list
  }, [info])
  const rows: Limit[] = useMemo(() => {
    if (limits) return limits
    return (recommended.data?.spend ?? []).map((s) => {
      const t = assets.find((a) => a.token.toLowerCase() === s.token.toLowerCase())
      const decimals = t?.decimals ?? 6
      return { token: s.token as Address, symbol: s.symbol, decimals, on: true, amount: fromUnits(BigInt(s.limit), decimals) }
    })
  }, [limits, recommended.data, assets])
  const editRows = (f: (r: Limit[]) => Limit[]) => setLimits(f(rows))
  const addable = assets.filter((a) => !rows.some((r) => r.token.toLowerCase() === a.token.toLowerCase()))
  // The call allowlist follows the caps: a capped asset is callable, a switched-off one is not; the other contracts the
  // backend recommends (Credits, Textile FX, the bridge) stay.
  const calls = useMemo(() => {
    if (!recommended.data) return [] as { to: Address; label: string }[]
    const isAsset = (a: string) => assets.some((x) => x.token.toLowerCase() === a.toLowerCase())
    const others = recommended.data.calls.filter((c) => !isAsset(c.to)).map((c) => ({ to: c.to as Address, label: c.label }))
    return [...rows.filter((r) => r.on).map((r) => ({ to: r.token, label: r.symbol })), ...others]
  }, [recommended.data, rows, assets])

  const input: GrantInput | null = useMemo(() => {
    if (!recommended.data || !info) return null
    const spend = rows.flatMap((r) => {
      const limit = r.on ? toUnits(r.amount, r.decimals) : null
      return limit && limit > BigInt(0) ? [{ token: r.token, limit, period: "day" as const }] : []
    })
    const d = Math.min(90, Math.max(1, Number(days) || 30))
    return { calls: calls.map((c) => ({ to: c.to })), spend, expiryDays: d, register }
  }, [recommended.data, info, rows, calls, days, register])

  // The grant's full price, quoted up front and again whenever the wallet's balances change (the relay's figures
  // depend on what the wallet holds): every amount the wallet must hold, per token, from each line's `needs` (CELO for
  // the KeyStore registrations, the stablecoin the relay fee is paid in). Not `needed` alone: it is only the native
  // part, and a line whose fee is in a stablecoin still carries CELO registration value (29 Nov: shown 0.189 CELO,
  // the grant asked for 0.379).
  const held = [balance.data?.value, ...(feeBalances.data ?? []).map((r) => r.result)].map((v) => String(v ?? "")).join(",")
  const quote = useQuery({
    queryKey: ["grant-quote", wallet?.address, held, JSON.stringify(input, (_k, v) => (typeof v === "bigint" ? v.toString() : v))],
    queryFn: () => quoteGrant(info!, wallet!, input!),
    enabled: Boolean(info && wallet && input && step !== "start"),
    retry: false,
    // Keep showing the last price while the next one loads (the key changes with every balance change).
    placeholderData: (prev) => prev,
  })
  const needs = useMemo(() => grantNeeds(quote.data, info?.chainId ?? 0), [quote.data, info?.chainId])
  const needed = needs.get(ZERO) ?? BigInt(0)
  const enough = balance.data ? balance.data.value >= needed : false
  // Stablecoins the quote asks for (the relay fee): each must be held in full.
  const feeNeeds = feeTokens.flatMap((t, i) => {
    const amount = needs.get(t.address.toLowerCase())
    const have = feeBalances.data?.[i]?.result
    return amount && amount > BigInt(0) ? [{ symbol: t.symbol, decimals: t.decimals, amount, ok: typeof have === "bigint" && have >= amount }] : []
  })
  // An incomplete quote (the wallet is short, so the relay could not simulate the grant) names the CELO but not the
  // relay fee yet: the fee is not "ready" until a complete quote says it is held (30 Nov 2026, Celo Sepolia: the grant
  // went through once the quote came back complete and every amount in it was held).
  const complete = quote.data ? quoteComplete(quote.data) : false
  const feeReady = quote.data ? complete && feeNeeds.every((f) => f.ok) && (feeNeeds.length > 0 || feeHeuristic) : feeHeuristic
  // The quote says the wallet can't pay this grant yet: no passkey prompt that is sure to fail (29 Nov).
  // Only the latest quote, finished, decides (30 Nov 2026: while a new quote loaded after a balance change there was no
  // data, the dialog read "nothing needed" and offered Continue with 0.2 of the 0.38 CELO the grant took).
  const priced = Boolean(quote.data) && !quote.isFetching && !quote.isPlaceholderData
  // Without a stablecoin the relay can't price the grant at all (it named only the root registration, 0.189 CELO, with
  // no total in its reason), so the stablecoin is asked for first.
  const hasFeeToken = feeHeuristic
  const ready = priced && enough && feeReady
  const short = priced && !ready
  // What is still missing for the grant, plus 5% and 0.005 for the fee moving, rounded up to 4 decimals: the amount
  // "Send from your wallet" starts with.
  const shortfall = useMemo(() => {
    const have = balance.data?.value ?? BigInt(0)
    if (needed <= have) return ""
    const missing = needed - have
    const step = BigInt(10) ** BigInt(14)
    const padded = missing + missing / BigInt(20) + BigInt(5) * BigInt(10) ** BigInt(15)
    return fromUnits(((padded + step - BigInt(1)) / step) * step, 18)
  }, [needed, balance.data])

  // What "Send from your wallet" starts with for the relay fee: the first short stablecoin's gap, padded; before a
  // complete quote names it, 1.2 (a first grant's fee with registration was quoted at 1.016 USDC, 30 Nov 2026).
  const feeShort = feeNeeds.find((f) => !f.ok)
  const feeAmount = feeShort ? fromUnits(padded(feeShort.amount - (feeHeldUnits(feeShort.symbol) ?? BigInt(0)), feeShort.decimals), feeShort.decimals) : "1.2"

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
    // The wallet the Mind had before this grant: granting again on the same wallet keeps its ERC-8004 identity.
    const before = queryClient.getQueryData<{ address?: string } | null>(mindKeys.wallet(mindId))?.address?.toLowerCase()
    try {
      setStatus("Waiting for your passkey")
      const granted = await grantMindSession(info, wallet, input)
      setStatus("Saving the session")
      await walletApi.connect(mindId, { address: granted.address, sessionPrivateKey: granted.sessionPrivateKey, session: granted.session, grantTx: granted.grantTx })
      rememberOwnerPasskey(info, wallet)
      forgetWalletMadeHere(granted.address)
      await queryClient.invalidateQueries({ queryKey: mindKeys.wallet(mindId) })
      // The wallet's ERC-8004 agent identity, held by the wallet the owner controls. A passkey wallet is never
      // registered by the SDK on its own (each transaction needs the passkey), so it is the next step, priced first.
      const auto = granted.agentIdentity
      if (auto?.agentId !== undefined) {
        await identityApi.linkErc8004(mindId, { agentId: String(auto.agentId), ...(auto.transactionHash ? { txHash: auto.transactionHash } : {}) }).catch(() => undefined)
        await queryClient.invalidateQueries({ queryKey: ["minds", mindId, "identity"] })
        setStep("done")
      } else {
        // A new grant on a wallet that already holds this Mind's identity skips the step (Ancung, 5 Dec 2026: after a
        // revoke and a new grant it offered Register again for agent #1234, which the registry would refuse).
        const known = before === granted.address.toLowerCase() ? await identityApi.get(mindId).catch(() => null) : null
        setStep(known?.erc8004 ? "done" : "identity")
      }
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
      top={<SetupStepper current={STEPPER[step]} />}
      title={step === "done" ? "Wallet connected" : step === "identity" ? `Register ${mindName}'s identity` : `Connect a wallet for ${mindName}`}
      description={
        step === "start" ? `${mindName} gets its own Altana smart wallet on ${info.name}. You hold it with a passkey on this device; ${mindName} only gets a session with the limits you set, which you can revoke at any time.`
          : step === "fund" ? `Add a little ${native} for the network fees, and the stablecoins ${mindName} will pay with.`
            : step === "limits" ? `What ${mindName} may do. The wallet refuses anything outside these limits on chain, even if ${mindName} is fooled.`
              : step === "working" ? `What ${mindName} may do. The wallet refuses anything outside these limits on chain, even if ${mindName} is fooled.`
                : step === "identity" ? `${mindName} can now pay inside the limits you set. This last step is optional: it lists ${mindName} in the public ERC-8004 registry as an agent held by its wallet, so services can look it up.`
                : `${mindName} can pay, convert and top up your credits inside these limits. Revoke the session from Wallet at any time.`
      }
      footer={
        step === "start" ? (
          // Stacked full width, the main one on top: side by side the two labels broke onto two lines (Ancung, 5 Dec).
          <div className="flex w-full flex-col gap-3">
            <Button disabled={busy} onClick={() => void pick(true)}>{busy ? <Spinner /> : <FingerprintIcon />} {busy ? "Waiting for your passkey" : "Create with a passkey"}</Button>
            <Button variant="outline" disabled={busy} onClick={() => void pick(false)}><KeyRoundIcon /> Use a passkey I made</Button>
          </div>
        ) : step === "fund" ? (
          // No waiting button while the fee coin is short: "Send from your wallet" above is the action then (Axel, 29 Nov).
          ready ? <Button onClick={() => setStep("limits")}>Continue</Button> : null
        ) : step === "limits" ? (
          <>
            <Button variant="outline" onClick={() => setStep("fund")}>Back</Button>
            <Button disabled={!input || input.spend.length === 0 || !ready} onClick={() => void grant()}>{short ? "Add funds first" : !priced ? <>{quote.isError ? <FingerprintIcon /> : <Spinner />} Checking the price</> : <><FingerprintIcon /> Grant with passkey</>}</Button>
          </>
        ) : step === "working" ? (
          // The grant in progress: the spinner sits in the button that started it, with what it waits for.
          <Button disabled className="w-full"><Spinner /> {status}</Button>
        ) : step === "identity" ? (
          // Full width like the dialog's Register button above it, so the two choices read as equals (Ancung, 5 Dec).
          <Button variant="outline" className="w-full" onClick={() => setStep("done")}>Skip for now</Button>
        ) : step === "done" ? (
          <Button onClick={() => close(false)}><CheckIcon /> Done</Button>
        ) : null
      }
    >
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      {step === "start" && madeHere.length ? (
        <div className="flex flex-col gap-2 text-sm">
          <p className="text-muted-foreground">Made in this browser, not active yet:</p>
          {madeHere.map((w) => (
            <Button key={w.address} variant="outline" className="justify-start" disabled={busy} onClick={() => { setError(null); setWallet(w); setStep("fund") }}>
              <KeyRoundIcon /> Continue with <span className="font-mono">{shortAddress(w.address)}</span>
            </Button>
          ))}
        </div>
      ) : null}
      {step === "fund" && wallet ? (
        <div className="flex flex-col gap-3 text-sm">
          <div className="flex items-center gap-2 rounded-md bg-muted p-3">
            <span className="min-w-0 flex-1 truncate font-mono text-xs">{wallet.address}</span>
            <CopyButton text={wallet.address} label="Copy address" />
          </div>
          <ul className="flex flex-col gap-1.5">
            <li className="flex items-start gap-2">
              {priced && enough && needed > BigInt(0) ? <CheckIcon className="mt-0.5 size-4 shrink-0 text-success" /> : <span className="mt-1.5 size-2 shrink-0 rounded-full bg-warning" />}
              <span>
                {native} for the registration: <strong>{balance.data ? fromUnits(balance.data.value, 18).slice(0, 8) : "…"}</strong>
                {needed > BigInt(0) ? <> of <strong>{fromUnits(needed, 18).slice(0, 8)}</strong> needed</> : null}
              </span>
            </li>
            <li className="flex items-start gap-2">
              {priced && feeReady ? <CheckIcon className="mt-0.5 size-4 shrink-0 text-success" /> : <span className="mt-1.5 size-2 shrink-0 rounded-full bg-warning" />}
              <span>
                {feeNeeds.length
                  ? <>{feeNeeds.map((f) => `${fromUnits(f.amount, f.decimals)} ${f.symbol}`).join(" and ")} for Altana&apos;s relay fee. Held: </>
                  : <>{feeTokens.map((t) => t.symbol).join(" or ")} for Altana&apos;s relay fee (about 1 for a first grant; the exact amount shows once the {native} is in). Held: </>}
                <strong>{feeHeld.map((f) => `${f.amount === null ? "…" : f.amount} ${f.symbol}`).join(", ")}</strong>
              </span>
            </li>
          </ul>
          {quote.isError ? <p className="text-muted-foreground">Price check: {why(quote.error)}</p> : null}
          {!hasFeeToken ? (
            <>
              <p className="text-muted-foreground">First a stablecoin: Altana takes its relay fee in one, and can only price the whole grant once the wallet holds some.</p>
              <FundFromWallet key="fee-first" to={wallet.address as Address} defaultSymbol={feeSymbol} defaultAmount="1.2" />
            </>
          ) : !priced ? (
            <p className="flex items-center gap-2 text-muted-foreground"><Spinner /> Working out the exact price</p>
          ) : !enough ? (
            <FundFromWallet key={`native-${shortfall}`} to={wallet.address as Address} defaultSymbol={native} defaultAmount={shortfall} />
          ) : feeShort ? (
            <FundFromWallet key={`fee-${feeShort.amount}`} to={wallet.address as Address} defaultSymbol={feeShort.symbol} defaultAmount={feeAmount} />
          ) : !ready ? (
            <p className="flex items-center gap-2 text-muted-foreground"><Spinner /> Checking the full price again</p>
          ) : (
            <p className="text-success">Ready. Continue to set what {mindName} may do.</p>
          )}
          <p className="text-muted-foreground">Or send it from any other wallet to the address above. {info.faucet ? <>On {info.name} you can get test {native} from the <a className="underline" href={info.faucet} target="_blank" rel="noreferrer">faucet</a>.</> : null}</p>
        </div>
      ) : null}
      {step === "identity" && wallet ? <RegisterIdentity mindId={mindId} mindName={mindName} wallet={wallet} onDone={() => setStep("done")} /> : null}
      {step === "limits" && recommended.data ? (
        <div className="flex flex-col gap-4 text-sm">
          <div className="flex flex-col gap-2">
            <p className="font-medium">Most it may spend per day</p>
            {rows.map((r) => (
              <div key={r.token} className={`flex items-center gap-3 ${r.on ? "" : "opacity-60"}`}>
                <Switch checked={r.on} onCheckedChange={(on) => editRows((rs) => rs.map((x) => (x.token === r.token ? { ...x, on } : x)))} aria-label={`Let ${mindName} spend ${r.symbol}`} />
                <Logo src={assetLogo(r.symbol)} label={r.symbol} />
                <span className="w-16 shrink-0">{r.symbol}</span>
                <Input inputMode="decimal" className="w-28" disabled={!r.on} value={r.amount} onChange={(e) => editRows((rs) => rs.map((x) => (x.token === r.token ? { ...x, amount: e.target.value } : x)))} aria-label={`${r.symbol} per day`} />
                <span className="text-muted-foreground">per day</span>
                {r.added ? (
                  <Button size="icon-sm" variant="ghost" aria-label={`Remove ${r.symbol}`} onClick={() => editRows((rs) => rs.filter((x) => x.token !== r.token))}><XIcon /></Button>
                ) : null}
              </div>
            ))}
            {addable.length ? (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-muted-foreground">Add asset:</span>
                {addable.map((a) => (
                  <Button key={a.token} size="sm" variant="outline" className="gap-1.5" onClick={() => editRows((rs) => [...rs, { ...a, on: true, amount: "10", added: true }])}>
                    <PlusIcon /> <Logo src={assetLogo(a.symbol)} label={a.symbol} className="size-4" /> {a.symbol}
                  </Button>
                ))}
              </div>
            ) : null}
            {rows.every((r) => !r.on) ? <p className="text-muted-foreground">With every asset off, {mindName} can&apos;t pay for anything.</p> : null}
          </div>
          <div className="flex flex-col gap-1">
            <p className="font-medium">It may only call</p>
            <ul className="list-disc pl-5 text-muted-foreground">{calls.map((c) => <li key={c.to}>{c.label}</li>)}</ul>
          </div>
          <div className="flex items-center gap-2">
            <Label htmlFor="days">Session ends after</Label>
            <Input id="days" inputMode="numeric" className="w-20" value={days} onChange={(e) => setDays(e.target.value)} />
            <span>days</span>
          </div>
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="font-medium">Record it in Altana&apos;s KeyStore</p>
              <p className="text-muted-foreground">Anyone can then check what {mindName} may do. It costs a registration fee in {native}{info.testnet ? "" : " (about 10 to 11 CELO on mainnet)"}.</p>
            </div>
            <Switch checked={register} onCheckedChange={setRegister} aria-label="Record in KeyStore" />
          </div>
          {short ? (
            <p className="rounded-md bg-warning-soft p-3 text-foreground">
              With these settings the grant needs {fromUnits(needed, 18).slice(0, 8)} {native}
              {feeNeeds.length ? <> and {feeNeeds.map((f) => `${fromUnits(f.amount, f.decimals)} ${f.symbol}`).join(" and ")}</> : null}; the wallet holds{" "}
              {balance.data ? fromUnits(balance.data.value, 18).slice(0, 8) : "…"} {native}
              {feeHeld.length ? <>, {feeHeld.map((f) => `${f.amount ?? "…"} ${f.symbol}`).join(", ")}</> : null}. Go Back to add the rest
              {register ? <>, or turn off the KeyStore record</> : null}.
            </p>
          ) : null}
          {quote.isError ? <p className="text-muted-foreground">The price could not be checked right now ({why(quote.error)}); the grant may still work.</p> : null}
        </div>
      ) : null}
    </ResponsiveDialog>
  )
}
