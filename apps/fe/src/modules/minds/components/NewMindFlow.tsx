"use client"

import { useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import { isKnownTemplate } from "@/modules/minds/data/templates"
import { toast } from "sonner"
import { ErrorRetry } from "@/components/elements/ErrorRetry"
import { mindHref } from "@/components/layout/nav"
import { ApiError, isApiCode } from "@/lib/api"
import { useLeaveTryOut, useSession, useSignOut } from "@/modules/auth/hooks/useSession"
import { useCreateMind, useMinds } from "@/modules/minds/hooks/useMinds"
import { ChooseMindStep } from "@/modules/minds/components/ChooseMindStep"
import { MindReady } from "@/modules/minds/components/MindReady"

/**
 * `/minds/new`: Choose a Mind (L2), then the ready moment (L3.5), which offers to connect a wallet now or later.
 * A Mind needs no wallet to chat: the owner connects an Altana wallet and grants the Mind a session (daily
 * spend caps, enforced on chain) whenever they like, here or in Wallet. Try-out users have no wallet, so they
 * go straight to the chat.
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
  const minds = useMinds().data
  const leaveTryOut = useLeaveTryOut()
  const signOut = useSignOut()

  const [templateId, setTemplateId] = useState<string | null>(() => {
    const id = template ?? (typeof window === "undefined" ? null : rememberedPick())
    return isKnownTemplate(id) ? id : null
  })
  const [name, setName] = useState("")
  const [ready, setReady] = useState<string | null>(null)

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

  if (session.isError) {
    return <ErrorRetry fullPage message="Could not reach HelloFugu. Check your connection and try again." onRetry={() => void session.refetch()} />
  }
  if (!session.data) return <div className="min-h-dvh bg-background" aria-busy="true" />

  const trimmedName = name.trim()

  if (ready && templateId) {
    return <MindReady mindId={ready} name={trimmedName} templateId={templateId} />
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
        const tryOut = Boolean(session.data?.demo)
        createMind.mutate(
          { templateId, name: trimmedName },
          {
            onSuccess: (mind) => (tryOut ? router.push(mindHref(mind.id)) : setReady(mind.id)),
            onError: (err) => toast.error(createErrorMessage(err)),
          }
        )
      }}
    />
  )
}

function createErrorMessage(err: unknown): string {
  if (isApiCode(err, "unknown_template")) return "This template is no longer available. Please choose another one."
  if (err instanceof ApiError && err.status === 401) return "Your session has expired. Please sign in again."
  return "Could not create the Mind. Please try again."
}
