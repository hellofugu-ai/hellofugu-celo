"use client"

import { useQueryClient } from "@tanstack/react-query"
import { usePathname, useRouter } from "next/navigation"
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { mindHref } from "@/components/layout/nav"
import { ArrowUpRightIcon } from "lucide-react"
import { toast } from "sonner"
import { isApiCode } from "@/lib/api"
import { explorerTxUrl } from "@/lib/format"
import { chatApi } from "@/modules/chat/api"
import { answerOutcome, type Answer, type Outcome } from "@/modules/chat/data/answer"
import { foldRun, paymentOf, paymentText, pendingStep, type RunEvent, type RunView } from "@/modules/runs/data/events"
import { toolLabel } from "@/modules/runs/data/steps"
import { chatKeys } from "@/modules/chat/hooks/useThread"
import { mindKeys } from "@/modules/minds/hooks/useMinds"
import { useChainInfo } from "@/providers/WalletProvider"

/** The run on screen right now: a message being answered, or a run resumed after an approval. */
export type ActiveRun = {
  id: number
  threadId: string | null
  /** The user's message; null when an approval resumed an earlier run. */
  message: string | null
  /** The run that was resumed, so the thread shows the new events in its place. */
  resumeOf: string | null
  /** The approval being answered, so its card can say "Sending" wherever it is shown. */
  answer: Answer | null
  /** The turn holds the top of the view: sent from here, or an answer to a turn that was. */
  pinned: boolean
  /** Started from a new chat (`/chat`), before the thread had an id. */
  newThread: boolean
  /** Free prompts left when the message was sent (null for a resumed run or when unknown), so the banner can count
   * this one at once: the backend only uses it once the reply ends (Ancung, 5 Dec 2026). */
  freeBefore: number | null
  events: RunEvent[]
  view: RunView
  streaming: boolean
  /** The request failed before or during the stream (network, 4xx/5xx). */
  failed: unknown
}

type ChatRun = {
  active: ActiveRun | null
  send: (message: string, threadId: string | null) => void
  /** Approve or decline a paused run. Progress and result show as one toast, on any screen. */
  resume: (answer: Answer & { threadId: string | null }) => void
  /** Stop the reply in progress (#121). The backend ends its stream with run.finished "canceled". */
  stop: () => void
  /** Stop was pressed and the run hasn't ended yet. */
  stopping: boolean
}

const ChatRunContext = createContext<ChatRun | null>(null)

/**
 * One chat run at a time per Mind, shared by the chat, the live view and the Approvals badge
 * (apps/fe/CLAUDE.md). It lives in the Mind layout so the stream survives the move from
 * `/chat` to `/chat/{threadId}` when a new thread gets its id.
 */
export function ChatRunProvider({ mindId, children }: { mindId: string; children: ReactNode }) {
  const queryClient = useQueryClient()
  const router = useRouter()
  const pathname = usePathname()
  const [active, setActive] = useState<ActiveRun | null>(null)
  const nextId = useRef(1)
  // The chain's explorer for the answer toasts' Explorer button (results without their own `explorer` link).
  const info = useChainInfo()
  const explorerRef = useRef<string | null>(null)
  useEffect(() => {
    explorerRef.current = info?.explorer ?? null
  }, [info])
  // Stop pressed for this run (by its local id). The run id only comes with the first event, and
  // the engine can think for a while before it: a Stop pressed then waits for it (Ancung, 10 Nov:
  // Stop during "Thinking..." sent nothing).
  const stopFor = useRef<number | null>(null)
  const cancelSent = useRef<string | null>(null)
  const [stopping, setStopping] = useState(false)
  const sendCancel = useCallback((runId: string) => {
    if (cancelSent.current === runId) return
    cancelSent.current = runId
    // 409 not_running: it ended on its own first; nothing to tell the owner.
    chatApi.cancel(runId).catch((err) => {
      if (isApiCode(err, "not_running")) return
      setStopping(false)
      toast.error("Could not stop the reply", { description: "Please try again." })
    })
  }, [])
  const pathRef = useRef(pathname)
  useEffect(() => {
    pathRef.current = pathname
  }, [pathname])

  const run = useCallback(
    async (
      start: Omit<ActiveRun, "id" | "events" | "view" | "streaming" | "failed">,
      open: (onEvent: (e: RunEvent) => void) => Promise<void>,
      /** Events already known (a resumed run's earlier ones), so the turn never empties for a moment. */
      known: RunEvent[] = []
    ): Promise<{ view: RunView; failed: unknown }> => {
      const id = nextId.current++
      const events: RunEvent[] = [...known]
      let failed: unknown = null
      let threadId = start.threadId
      const update = (patch: Partial<ActiveRun>) =>
        setActive((cur) => (cur?.id === id ? { ...cur, ...patch, events: [...events], view: foldRun(events) } : cur))
      setActive({ ...start, id, events: [...events], view: foldRun(events), streaming: true, failed: null })

      try {
        await open((e) => {
          events.push(e)
          if (stopFor.current === id && e.runId) sendCancel(e.runId)
          if (!threadId && e.type === "run.started" && e.threadId) {
            threadId = e.threadId
            // A new thread got its id: give it its own URL (the layout, and this run, stay mounted).
            const chatPath = mindHref(mindId, "chat")
            if (pathRef.current === chatPath) router.replace(`${chatPath}/${threadId}`)
            void queryClient.invalidateQueries({ queryKey: mindKeys.recentChats(mindId) })
          }
          // A payment that has its result moved (or tried to move) money: read the wallet and the
          // payments again now, not when the reply ends (Ancung, 11 Nov: a split bill or a purchase
          // goes on working after it pays).
          const toolOf = e.tool ?? events.find((x) => x.type === "tool.called" && x.toolCallId === e.toolCallId)?.tool
          if ((e.type === "tool.result" || e.type === "tool.error") && toolOf === "send_payment") {
            void queryClient.invalidateQueries({ queryKey: mindKeys.wallet(mindId) })
          }
          if (e.type === "tool.approval_required" && e.toolCallId) {
            // Recent chats marks the chat as waiting at once (A), and if the owner is in another
            // chat, a toast says so with a way there (Ancung, 11 Nov: no Approvals page any more).
            void queryClient.invalidateQueries({ queryKey: mindKeys.approvals(mindId) })
            const there = threadId ? `${mindHref(mindId, "chat")}/${threadId}` : null
            if (there && pathRef.current !== there) {
              const payment = paymentOf(pendingStep({ toolCallId: e.toolCallId, tool: e.tool ?? "", args: e.args }))
              toast("Approval needed", {
                description: payment ? `${paymentText(payment)} to ${payment.to}` : toolLabel(e.tool ?? ""),
                action: { label: "Open", onClick: () => router.push(there) },
                duration: 10_000,
              })
            }
          }
          update({ threadId })
        })
        update({ streaming: false, threadId })
        if (stopFor.current === id) {
          stopFor.current = null
          setStopping(false)
        }
      } catch (err) {
        failed = err
        update({ streaming: false, failed: err, threadId })
        if (stopFor.current === id) {
          stopFor.current = null
          setStopping(false)
        }
      }

      // Read the stored thread back; once it holds this run, the thread shows it from there.
      await Promise.all([
        threadId ? queryClient.invalidateQueries({ queryKey: chatKeys.thread(mindId, threadId) }) : null,
        queryClient.invalidateQueries({ queryKey: mindKeys.recentChats(mindId) }),
        queryClient.invalidateQueries({ queryKey: mindKeys.approvals(mindId) }),
        queryClient.invalidateQueries({ queryKey: mindKeys.all }),
        // The reply used a free prompt or credits: read them again now, not at the next 15 s poll (Ancung, 5 Dec:
        // the banner still read "5 of 5 free prompts left" after the first reply).
        queryClient.invalidateQueries({ queryKey: ["credits"] }),
      ])
      return { view: foldRun(events), failed }
    },
    [mindId, queryClient, router, sendCancel]
  )

  const value = useMemo<Omit<ChatRun, "stop" | "stopping">>(
    () => ({
      active,
      send: (message, threadId) => {
        const freeBefore = queryClient.getQueryData<{ freePromptsLeft?: number }>(["credits", "status"])?.freePromptsLeft ?? null
        void run({ threadId, message, resumeOf: null, answer: null, pinned: true, newThread: threadId === null, freeBefore }, (onEvent) =>
          chatApi.send(mindId, threadId ? { message, threadId } : { message }, onEvent)
        )
      },
      resume: ({ threadId, ...answer }) => {
        const { runId, toolCallId, action } = answer
        const toastId = `answer-${toolCallId}`
        showOutcome(toastId, answerOutcome(answer, { view: foldRun([]), streaming: true, failed: null }), explorerRef.current)
        // The resumed stream only carries new events. Start from the ones already on screen (this
        // run in progress, or the thread's cache) so the turn doesn't empty and jump the view (Ancung).
        const same = active?.view.runId === runId ? active : null
        const known = same?.events ?? queryClient.getQueryData<RunEvent[]>(chatKeys.run(runId)) ?? []
        const pinned = Boolean(same?.pinned)
        // The answered tool's result ends the wait: say how it went and drop it from the waiting
        // lists at once, not when the Mind's reply ends (Ancung, 11 Nov).
        let told = false
        const seen: RunEvent[] = [...known]
        const watch = (e: RunEvent) => {
          seen.push(e)
          if (told || e.toolCallId !== toolCallId || (e.type !== "tool.result" && e.type !== "tool.error")) return
          told = true
          showOutcome(toastId, answerOutcome(answer, { view: foldRun(seen), streaming: true, failed: null }), explorerRef.current)
          void queryClient.invalidateQueries({ queryKey: mindKeys.approvals(mindId) })
        }
        void run(
          { threadId, message: null, resumeOf: runId, answer, pinned, newThread: false, freeBefore: null },
          async (onEvent) => {
            if (known.length === 0)
              (await queryClient.fetchQuery({ queryKey: chatKeys.run(runId), queryFn: () => chatApi.runEvents(runId) })).forEach((e) => {
                onEvent(e)
                seen.push(e)
              })
            await chatApi.resume(runId, action, { toolCallId }, (e) => {
              onEvent(e)
              watch(e)
            })
            await queryClient.invalidateQueries({ queryKey: chatKeys.run(runId) })
          },
          known
        ).then((end) => showOutcome(toastId, answerOutcome(answer, { ...end, streaming: false }), explorerRef.current))
      },
    }),
    [active, mindId, queryClient, run]
  )
  const stop = useCallback(() => {
    if (!active?.streaming) return
    stopFor.current = active.id
    setStopping(true)
    const runId = active.view.runId ?? active.events.find((e) => e.runId)?.runId
    // No run id yet: it is sent as soon as the first event brings one (see `run`).
    if (runId) sendCancel(runId)
  }, [active, sendCancel])
  const withStop = useMemo(() => ({ ...value, stop, stopping }), [value, stop, stopping])

  return <ChatRunContext.Provider value={withStop}>{children}</ChatRunContext.Provider>
}

/** One toast per answer (Ancung, 9 Nov): "Sending …", then sent with an Explorer button, or why not. */
function showOutcome(id: string, outcome: Outcome, explorer: string | null) {
  const href = outcome.explorer ?? (outcome.txHash && explorer ? explorerTxUrl(explorer, outcome.txHash) : null)
  const opts = {
    id,
    description: outcome.detail,
    action: href
      ? { label: <ExternalLabel>Explorer</ExternalLabel>, onClick: () => window.open(href, "_blank", "noopener,noreferrer") }
      : undefined,
  }
  if (outcome.kind === "sending") toast.loading(outcome.title, opts)
  else if (outcome.kind === "sent") toast.success(outcome.title, { ...opts, duration: 10_000 })
  else if (outcome.kind === "declined") toast(outcome.title, opts)
  else toast.error(outcome.title, { ...opts, duration: 10_000 })
}

// A drawn arrow, not "↗": Windows renders that character as a blue emoji (Ancung, 9 Nov).
function ExternalLabel({ children }: { children: ReactNode }) {
  return (
    <span className="flex items-center gap-1">
      {children}
      <ArrowUpRightIcon className="size-3.5" />
    </span>
  )
}

/** The run in progress, or null, also outside a Mind's layout (the sidebar uses it for its dot). */
export function useActiveRun(): ActiveRun | null {
  return useContext(ChatRunContext)?.active ?? null
}

export function useChatRun(): ChatRun {
  const ctx = useContext(ChatRunContext)
  if (!ctx) throw new Error("useChatRun needs a ChatRunProvider (the Mind layout)")
  return ctx
}
