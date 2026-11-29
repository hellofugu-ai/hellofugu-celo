"use client"

import { useRouter } from "next/navigation"
import { useEffect, useMemo, useState } from "react"
import { isKnownTemplate } from "@/modules/minds/data/templates"
import { toast } from "sonner"
import { ErrorRetry } from "@/components/elements/ErrorRetry"
import { mindHref } from "@/components/layout/nav"
import { ApiError, isApiCode } from "@/lib/api"
import { useLeaveTryOut, useSession, useSignOut } from "@/modules/auth/hooks/useSession"
import { checkLimits, DEFAULT_PER_PAYMENT } from "@/modules/minds/data/limits"
import { useCreateMind, useMinds } from "@/modules/minds/hooks/useMinds"
import { useSetUpMind } from "@/modules/minds/hooks/useSetUpMind"
import { OwnerActionError, wrongAccountText } from "@/modules/wallet/data/ownerAction"
import { ChooseMindStep } from "@/modules/minds/components/ChooseMindStep"
import { SetLimitsStep } from "@/modules/minds/components/SetLimitsStep"
import { MindReady } from "@/modules/minds/components/MindReady"

const SIGN_TOAST_ID = "meteor-sign"

type Notice = { text: string; retry: string }

/**
 * `/minds/new`: Choose a Mind (L2), then Set limits (L3), then the ready moment (L3.5).
 * Every value lives here, so going back and forth keeps what the user typed.
 * Try-out users have no wallet to sign with: their Minds pay from the shared demo wallet,
 * so they skip the limits step (docs/api-contract.md, try-out users).
 */
// A template picked on the landing page by someone not signed in yet survives the trip through sign-in (this tab only).
const PICK_KEY = "hellofugu.pickTemplate"
function rememberedPick(): string | null {
  try {
    return sessionStorage.getItem(PICK_KEY)
  } catch {
    return null
  }
}

export function NewMindFlow({ template }: { template?: string } = {}) {
  const router = useRouter()
  const session = useSession()
  const createMind = useCreateMind()
  const setUp = useSetUpMind()
  const minds = useMinds().data
  const leaveTryOut = useLeaveTryOut()
  const signOut = useSignOut()

  const [step, setStep] = useState<"choose" | "limits">("choose")
  const [templateId, setTemplateId] = useState<string | null>(() => {
    const id = template ?? (typeof window === "undefined" ? null : rememberedPick())
    return isKnownTemplate(id) ? id : null
  })
  const [name, setName] = useState("")
  const [perPayment, setPerPayment] = useState(DEFAULT_PER_PAYMENT)
  const [rows, setRows] = useState<string[]>([""])
  const [notice, setNotice] = useState<Notice | null>(null)
  const [ready, setReady] = useState<{ mindId: string; perTransactionNear: string } | null>(null)
  const check = useMemo(() => checkLimits(perPayment, rows), [perPayment, rows])

  const signedOut = session.isSuccess && !session.data
  // Read once on the first render (above), so a later visit doesn't pick it again.
  useEffect(() => {
    if (!session.data) return
    try {
      sessionStorage.removeItem(PICK_KEY)
    } catch {
      // Storage blocked: nothing was kept.
    }
  }, [session.data])
  useEffect(() => {
    if (!signedOut) return
    if (isKnownTemplate(templateId)) {
      try {
        sessionStorage.setItem(PICK_KEY, templateId)
      } catch {
        // Storage blocked: the visitor picks the card again after signing in.
      }
    }
    router.replace("/")
  }, [signedOut, router, templateId])

  // Tell the user where to look while the wallet window is open (L3.3).
  useEffect(() => {
    if (setUp.stage === "signing") {
      toast("Waiting for your signature in Meteor", { id: SIGN_TOAST_ID, duration: Infinity })
    } else {
      toast.dismiss(SIGN_TOAST_ID)
    }
  }, [setUp.stage])

  if (session.isError) {
    return <ErrorRetry fullPage message="Could not reach HelloFugu. Check your connection and try again." onRetry={() => void session.refetch()} />
  }
  if (!session.data) return <div className="min-h-dvh bg-background" aria-busy="true" />

  const trimmedName = name.trim()

  if (ready && templateId) {
    return <MindReady mindId={ready.mindId} name={trimmedName} templateId={templateId} perTransactionNear={ready.perTransactionNear} />
  }

  if (step === "limits" && templateId) {
    return (
      <SetLimitsStep
        name={trimmedName}
        templateId={templateId}
        perPayment={perPayment}
        onPerPaymentChange={setPerPayment}
        rows={rows}
        onRowsChange={setRows}
        check={check}
        stage={setUp.stage}
        notice={notice}
        onBack={setUp.createdMindId ? undefined : () => setStep("choose")}
        onSubmit={() => {
          setNotice(null)
          setUp.mutate(
            { templateId, name: trimmedName, perTransactionNear: perPayment.trim(), whitelist: check.whitelist, startedAt: Date.now() },
            {
              // Built too late to open Meteor from this click: the button now says "Sign in Meteor" (#260).
              onSuccess: (r) => {
                if (r.status === "done") setReady({ mindId: r.mindId, perTransactionNear: r.wallet.policy?.perTransactionNear ?? perPayment.trim() })
              },
              onError: (err) => setNotice(setUpNotice(err, trimmedName)),
            }
          )
        }}
      />
    )
  }

  return (
    <ChooseMindStep
      picked={templateId}
      onPick={setTemplateId}
      name={name}
      onNameChange={setName}
      busy={createMind.isPending}
      tryOut={Boolean(session.data?.demo)}
      // Always a way out: a try-out goes back to the wallets, a first-time owner can sign out,
      // and an owner making another Mind goes back to the one they have.
      leave={
        session.data?.demo
          ? { label: "Use a wallet instead", onClick: leaveTryOut }
          : minds?.[0]
            ? { label: `Back to ${minds[0].name}`, href: mindHref(minds[0].mindId) }
            : { label: "Sign out", onClick: () => signOut.mutate(undefined, { onSettled: () => router.replace("/") }) }
      }
      onContinue={() => {
        if (!templateId) return
        if (!session.data?.demo) {
          setStep("limits")
          return
        }
        createMind.mutate(
          { templateId, name: trimmedName },
          {
            onSuccess: (mind) => router.push(mindHref(mind.id)),
            onError: (err) => toast.error(createErrorMessage(err)),
          }
        )
      }}
    />
  )
}

function setUpNotice(err: unknown, name: string): Notice {
  if (err instanceof OwnerActionError && err.step === "sign") {
    const wrong = wrongAccountText(err)
    if (wrong) return { text: wrong, retry: "Try again" }
    // The wallet sent the transaction but the contract refused it (it carries the execution error).
    if (/ExecutionError|FunctionCallError|publishing_transaction_failed/.test(errorText(err.cause))) {
      return {
        text: `Meteor signed, but outlayer.testnet refused the transaction, so the limits weren't saved. ${name} is waiting; try again later.`,
        retry: "Try again",
      }
    }
    return {
      text: `Meteor didn't sign, so the limits weren't saved. ${name} is waiting, and your limits are still here.`,
      retry: "Try again",
    }
  }
  if (err instanceof OwnerActionError && err.step === "check") {
    return { text: "Meteor signed, but the limits do not show yet. Please check again.", retry: "Check again" }
  }
  const cause = err instanceof OwnerActionError ? err.cause : err
  if (isApiCode(cause, "outlayer_error", "outlayer_unreachable")) {
    return { text: "The wallet service did not respond. No transaction was signed. Please try again later.", retry: "Try again" }
  }
  return { text: `Could not set up ${name}. Nothing was signed. Try again.`, retry: "Try again" }
}

function errorText(err: unknown): string {
  if (err instanceof Error) return err.message
  try {
    return JSON.stringify(err)
  } catch {
    return String(err)
  }
}

function createErrorMessage(err: unknown): string {
  if (isApiCode(err, "unknown_template")) return "This template is no longer available. Please choose another one."
  if (err instanceof ApiError && err.status === 401) return "Your session has expired. Please sign in again."
  return "Could not create the Mind. Please try again."
}
