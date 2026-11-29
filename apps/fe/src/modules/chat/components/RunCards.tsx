"use client"

import {
  ArrowUpRightIcon,
  CheckIcon,
  CircleSlashIcon,
  HourglassIcon,
  XIcon,
} from "lucide-react"
import { cn } from "cn"
import { Badge } from "@/components/ui/badge"
import { explorerTxUrl } from "@/lib/format"
import { useChainInfo } from "@/providers/WalletProvider"
import { usePayments } from "@/modules/minds/hooks/useMinds"
import { approvalDetails } from "@/modules/runs/data/approvalDetails"
import { paymentOf, paymentText, type Payment, type ToolStep } from "@/modules/runs/data/events"
import { toolLabel } from "@/modules/runs/data/steps"
import type { ApiWallet } from "@/modules/wallet/api"
import { ApprovalActions, ApprovalCheckList, ApprovalDetailLines } from "@/modules/wallet/components/ApprovalParts"
import { spentToday } from "@/modules/wallet/data/activity"
import { approvalChecks, refusalReasons } from "@/modules/wallet/data/checks"

// What a run did, in the chat (design C1.1, C1.3, C1.4, C1.7): a pill per tool, a receipt for a
// payment, a red card when the wallet session refused one, and an approval card while it waits.
// Wording: the session's limits are enforced on chain; a refused payment never shows a tx link.

/** A payment that went out: amount, who, and the transaction on the chain's explorer. */
export function PaymentReceipt({ payment, byRule }: { payment: Payment; byRule?: boolean }) {
  const info = useChainInfo()
  const href = payment.explorer ?? (payment.txHash && info ? explorerTxUrl(info.explorer, payment.txHash) : null)
  return (
    <div className="flex w-full flex-col gap-2.5 rounded-lg border border-border bg-surface p-4 md:max-w-[480px]">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 text-[15px] font-semibold break-words text-foreground">
          {paymentText(payment)} to {payment.to}
        </p>
        <Badge variant="success">
          <CheckIcon />
          Sent
        </Badge>
      </div>
      <To account={payment.to} />
      {byRule && <p className="text-xs text-muted-foreground">Approved by your rule, without asking you (Settings)</p>}
      {href && (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="flex w-fit items-center gap-1 rounded-sm text-[13px] font-medium text-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus"
        >
          See the payment on the explorer
          <ArrowUpRightIcon className="size-3.5" />
        </a>
      )}
    </div>
  )
}

/**
 * The wallet session refused it on chain (C1.4): over a daily spend cap (`limit_exceeded`), or a payment the
 * session doesn't allow (`not_allowed`). Nothing was sent, so no tx link.
 */
export function PaymentRefused({
  status,
  payment,
  wallet,
}: {
  status: "limit_exceeded" | "not_allowed"
  payment: Payment
  wallet: ApiWallet | null
  mindId: string
}) {
  const reasons = refusalReasons(payment, status, wallet)
  return (
    <div className="flex w-full flex-col gap-2.5 rounded-lg bg-danger-soft p-4 md:max-w-[480px]">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 text-[15px] font-semibold break-words text-foreground">{paymentText(payment)}, not sent</p>
        <Badge variant="destructive">
          <CircleSlashIcon />
          Blocked
        </Badge>
      </div>
      <To account={payment.to} />
      <ul className="flex flex-col gap-1.5 text-[13px] text-foreground">
        {reasons.map((r) => (
          <li key={r} className="flex items-center gap-2">
            <XIcon className="size-3.5 shrink-0 text-danger" />
            {r}
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted-foreground">
        The wallet session refused it on chain. Nothing left your wallet.{" "}
        {status === "limit_exceeded" ? "To allow more, grant a new session with a higher limit in Wallet." : "To allow it, grant a new session in Wallet."}
      </p>
    </div>
  )
}

/** A payment that failed for another reason (not the session's limits). */
export function PaymentFailed({ payment }: { payment: Payment }) {
  return (
    <div className="flex w-full flex-col gap-2 rounded-lg border border-border bg-surface p-4 md:max-w-[480px]">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 text-[15px] font-semibold break-words text-foreground">{paymentText(payment)}, not sent</p>
        <Badge variant="neutral">Didn&apos;t go through</Badge>
      </div>
      <To account={payment.to} />
    </div>
  )
}

/**
 * Waiting for the owner (C1.1). Answered right here (Ancung, 9 Nov; the design sent "Review and
 * approve" to Approvals): the same checks as Approvals (A1), and Approve only when nothing would
 * refuse it; otherwise the button leads to the fix. There is no Approvals page since 11 Nov: Recent
 * chats marks the chats that wait, and a toast says so when the owner is in another chat.
 */
export function ApprovalCard({
  mindId,
  name,
  step,
  wallet,
  busy,
  sending,
  onAnswer,
}: {
  mindId: string
  name: string
  step: ToolStep
  wallet: ApiWallet | null
  busy: boolean
  /** The answer on its way, if this card's: its button spins until the result replaces the card. */
  sending: "approve" | "decline" | null
  onAnswer: (action: "approve" | "decline") => void
}) {
  const payment = paymentOf(step)
  const details = payment ? null : approvalDetails(step)
  // What was already sent today in this token counts against the session's daily cap.
  const payments = usePayments(mindId, 50).data
  const spent = payment && payments ? spentToday(payments).find((t) => t.token.toLowerCase() === payment.token.toLowerCase())?.total : undefined
  const { checks, next } = payment ? approvalChecks(payment, wallet, spent) : { checks: [], next: "approve" as const }
  return (
    <div className="flex w-full flex-col gap-3 rounded-lg bg-warning-soft p-4 animate-in fade-in-0 slide-in-from-bottom-2 duration-200 ease-out motion-reduce:animate-none md:max-w-[480px]">
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 flex-1 text-sm font-semibold break-words text-foreground">
          {payment ? `${paymentText(payment)} to ${payment.to}` : (details?.title ?? toolLabel(step.tool))}
        </p>
        <Badge variant="warning">
          <HourglassIcon />
          Waiting for you
        </Badge>
      </div>
      {details && <ApprovalDetailLines details={details} />}
      <ApprovalCheckList checks={checks} />
      <ApprovalActions
        small
        mindId={mindId}
        next={next}
        sending={sending}
        busy={busy}
        onApprove={() => onAnswer("approve")}
        onDecline={() => onAnswer("decline")}
      />
    </div>
  )
}


function To({ account }: { account: string }) {
  return (
    <p className="flex min-w-0 items-center gap-2">
      <span className="text-xs text-muted-foreground">To</span>
      <span className={cn("min-w-0 truncate font-mono text-[13px] text-foreground")}>{account}</span>
    </p>
  )
}


