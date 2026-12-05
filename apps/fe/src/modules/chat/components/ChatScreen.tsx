"use client"

import Link from "next/link"
import { cn } from "cn"
import { ArrowDownIcon, CoinsIcon, KeyRoundIcon, NetworkIcon } from "lucide-react"
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { mindHref } from "@/components/layout/nav"
import { isApiCode } from "@/lib/api"
import { composerNote, introFor } from "@/modules/chat/data/intro"
import { TopUpDialog, useCredits } from "@/modules/credits/components/TopUpDialog"
import { creditsBlock } from "@/modules/chat/data/thread"
import { capsText, sessionActive } from "@/modules/wallet/data/checks"
import { useChatRun } from "@/modules/chat/hooks/ChatRunProvider"
import { useThread } from "@/modules/chat/hooks/useThread"
import { TRY_OUT_MESSAGES, useTryOutLeft } from "@/modules/chat/hooks/useTryOut"
import { useLeaveTryOut, useSession } from "@/modules/auth/hooks/useSession"
import { Composer } from "@/modules/chat/components/Composer"
import { templateLabel } from "@/modules/minds/data/minds"
import { useMind, useMindWallet } from "@/modules/minds/hooks/useMinds"
import { LiveView } from "@/modules/graph/components/LiveView"
import { setLiveOpen, useLiveOpen } from "@/modules/graph/data/liveOpen"
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer"
import { MEDIA, matches } from "@/lib/media"
import { pinGap, useChatScroll } from "@/modules/chat/hooks/useChatScroll"
import { dayLabel } from "@/modules/chat/data/thread"
import { Shown, TurnView } from "@/modules/chat/components/TurnView"
import { FirstChat, Centered, ThreadSkeleton } from "@/modules/chat/components/ChatStates"
import { onLiveDrawer } from "@/modules/graph/data/liveDrawer"
import { useMediaQuery } from "@/hooks/useMediaQuery"

/**
 * Chat (design 4 · Chat, C1): the thread, what each run did, and the composer. `threadId` null
 * is a new chat (C1.2). The run in progress lives in `ChatRunProvider`, so it survives the move
 * to `/chat/{threadId}`. The live view beside it (C2) comes next.
 */
export function ChatScreen({ mindId, threadId }: { mindId: string; threadId: string | null }) {
  const mind = useMind(mindId).data
  const wallet = useMindWallet(mindId).data ?? null
  const session = useSession()
  const thread = useThread(mindId, threadId)
  const { active, send, resume, stop, stopping } = useChatRun()

  const name = mind?.name ?? "Your Mind"
  const templateId = mind?.templateId ?? "general-assistant"
  // The session the owner granted was revoked or has ended: the Mind can chat, but can't pay until a new one.
  const sessionOff = Boolean(wallet && !sessionActive(wallet))
  // Try-out (T1.3 to T1.5): a message count, and a way to a real wallet.
  const tryOut = Boolean(session.data?.demo)
  const tryOutLeft = useTryOutLeft()
  const leaveTryOut = useLeaveTryOut()
  const outOfMessages =
    tryOut && (tryOutLeft === 0 || isApiCode(active?.failed, "demo_run_limit"))
  const caps = capsText(wallet)
  // The last run was refused for credits (402 insufficient_credits or daily_cap_reached): say so above the composer.
  const refusedFor = creditsBlock(active?.failed)
  const [topUpOpen, setTopUpOpen] = useState(false)
  // Free prompts left before pay as you go starts (wallet users only).
  const creditStatus = useCredits()
  const freeServer = tryOut ? null : creditStatus.data?.freePromptsLeft ?? null
  // A message sent counts at once (Ancung, 5 Dec 2026: the banner said "4 of 5" until the reply ended). The backend's
  // number wins once it is lower, and the guess is dropped for a send refused before it ran or a reply stopped, which
  // may not use a prompt.
  const freeBefore = active?.freeBefore ?? null
  const notCounted = (Boolean(active?.failed) && !active?.view.runId) || active?.view.status === "canceled"
  const freeLeft = freeServer !== null && freeBefore !== null && freeBefore > 0 && freeServer >= freeBefore && !notCounted ? freeBefore - 1 : freeServer
  const lowCredits = !tryOut && freeLeft === 0 && creditStatus.data?.credits != null && Number(creditStatus.data.credits.balanceUsd) < Number(creditStatus.data.credits.minRunUsd)
  // A refusal for credits stays on the last run, but once a top-up covers a reply the line goes (Ancung, 5 Dec 2026: it
  // still said "insufficient credits" after topping up, until the next message).
  const credits = refusedFor?.topUp && creditStatus.data?.credits != null && !lowCredits ? null : refusedFor

  // The live view (C2, #17): beside the chat from 1280 px, remembered per device; a sheet below that.
  const liveOpen = useLiveOpen()
  const wide = useMediaQuery(MEDIA.xl, false)
  const [liveSheet, setLiveSheet] = useState(false)
  // Phones get it as a drawer from the bottom (Ancung, 10 Nov), tablets as a sheet from the right.
  const [liveDrawer, setLiveDrawer] = useState(false)
  const [liveAnimate, setLiveAnimate] = useState(false)
  // Phones: the Live view button is in the top bar now (MobileHeader), not floating over the
  // messages, where it hid words (the phone check, 11 Nov).
  useEffect(() => onLiveDrawer(() => setLiveDrawer(true)), [])
  const toggleLive = () => {
    if (!matches(MEDIA.md)) return setLiveDrawer(true)
    if (!matches(MEDIA.xl)) return setLiveSheet(true)
    setLiveAnimate(true)
    setLiveOpen(!liveOpen)
  }

  // The run in progress belongs here if it's this thread's, or a new chat still waiting for its id.
  // On a new chat (`/chat`), the run started from this page stays on it until the move to
  // `/chat/{threadId}` lands. Before, it only stayed while streaming, so a reply that finished
  // before that move (slow in dev) dropped the page back to the empty "Hi, I'm …" for a moment
  // (Ancung, 9 Nov). A run from before this page opened (a later "New chat") isn't shown.
  const [openedAfter] = useState(() => active?.id ?? 0)
  const activeHere =
    active && (threadId ? active.threadId === threadId : active.newThread && active.id > openedAfter) ? active : null
  const activeRunId = activeHere ? (activeHere.resumeOf ?? activeHere.view.runId) : null
  const busy = Boolean(active?.streaming)

  // The run in progress keeps one key, `active-{id}`, whether it comes from the stream or from a
  // refetched thread (window focus refetches it mid-stream). A key change remounted the turn and
  // replayed its entrance, so the sent message and first thought seemed to appear twice (Ancung).
  const shown: Shown[] = thread.turns.map((t) =>
    activeHere && t.runId === activeRunId
      ? { key: `active-${activeHere.id}`, message: t.message, createdAt: t.createdAt, view: activeHere.view, live: activeHere.streaming, failed: activeHere.failed, read: true }
      : { key: t.runId, message: t.message, createdAt: t.createdAt, view: t.view, live: false, failed: null, read: t.read }
  )
  if (activeHere && !thread.turns.some((t) => t.runId === activeRunId)) {
    shown.push({
      key: `active-${activeHere.id}`,
      message: activeHere.message,
      createdAt: activeHere.view.at ?? new Date().toISOString(),
      view: activeHere.view,
      live: activeHere.streaming,
      failed: activeHere.failed,
      read: true,
    })
  }

  const isNew = !threadId && shown.length === 0
  const notFound = isApiCode(thread.error, "thread_not_found")

  // A message sent here pins its turn to the top of the view while the reply grows below it.
  const last = shown.at(-1)
  // The last turn keeps room below it while it's the one sent from here (also while answering
  // its approval), and the view glides it to the top only when a message is sent.
  const pinned = Boolean(activeHere?.pinned && last && last.view === activeHere.view)
  const pinKey = pinned && activeHere?.message ? `send-${activeHere.id}` : null
  const ready = !thread.isPending || !threadId || shown.length > 0
  const { ref: scrollRef, lastRef, onScroll, atBottom, toBottom, viewHeight } = useChatScroll(ready && shown.length > 0, pinKey)
  // The floating composer's height, so the content and "Latest" keep clear of it.
  const composerRef = useRef<HTMLDivElement>(null)
  const [composerHeight, setComposerHeight] = useState(120)
  useEffect(() => {
    const el = composerRef.current
    if (!el) return
    const observer = new ResizeObserver(() => setComposerHeight(el.offsetHeight))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // A new chat puts the composer in the middle, under the greeting, like Gemini (Ancung, 11 Nov);
  // the first message sends it gliding down to its usual place. It stays one composer, so what
  // was typed stays. `slotRef` is the gap FirstChat leaves for it; `lift` moves it there.
  const centered = isNew && !notFound && !outOfMessages
  const composerBox = useRef<HTMLDivElement>(null)
  const slotRef = useRef<HTMLDivElement>(null)
  const [slotHeight, setSlotHeight] = useState(0)
  const [lift, setLift] = useState(0)
  // No glide on the first placement, only when it moves after that.
  const [glide, setGlide] = useState(false)
  useLayoutEffect(() => {
    const wrap = composerRef.current
    const box = composerBox.current
    const area = wrap?.parentElement
    if (!centered || !wrap || !box || !area) return setLift(0)
    const place = () => {
      setSlotHeight(box.offsetHeight)
      const slot = slotRef.current
      if (!slot) return
      const slotTop = slot.getBoundingClientRect().top - area.getBoundingClientRect().top
      setLift(Math.max(0, wrap.offsetTop + box.offsetTop - slotTop))
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(area)
    observer.observe(box)
    const frame = requestAnimationFrame(() => setGlide(true))
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [centered, slotHeight])

  return (
    <div className="flex h-[calc(100dvh-3.5rem)] min-h-0 md:h-dvh">
    <div className="flex min-w-0 flex-1 flex-col">
      {/* No divider: the chat fades out under the header instead (Ancung, 9 Nov). */}
      <header className="hidden items-center gap-3 px-8 py-4 md:flex">
        <div className="flex min-w-0 flex-1 flex-col">
          <h1 className="truncate text-[17px] font-semibold text-foreground">{name}</h1>
          <p className="truncate text-xs text-muted-foreground">
            {templateLabel(templateId)}
            {/* Not "asks before every payment": an auto-approve rule (#167) can let small ones through. */}
            {tryOut ? ", guest without a wallet" : caps ? `, payments up to ${caps} a day` : ""}
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={toggleLive} aria-pressed={liveOpen} className="shrink-0 text-muted-foreground">
          <NetworkIcon />
          Live view
        </Button>
      </header>

      {/* Once a run was refused for credits, the line above the composer says it; no second banner. */}
      {!tryOut && freeLeft !== null && (freeLeft > 0 || (lowCredits && !credits)) && (
        <div role="status" className="mx-4 mt-3 flex items-center gap-3 rounded-md bg-brand-soft px-4 py-2 text-sm text-foreground md:mx-8">
          <p className="min-w-0 flex-1">
            {freeLeft > 0
              ? `${freeLeft} of ${creditStatus.data?.freePrompts ?? 5} free prompts left.`
              : "You have insufficient credits."}
            <span className="hidden sm:inline">{freeLeft > 0 ? " After that, replies are paid from your credits." : " Top up to keep chatting."}</span>
          </p>
          <Button size="sm" variant="outline" className="w-fit shrink-0" onClick={() => setTopUpOpen(true)}>
            Top up here
          </Button>
        </div>
      )}
      <TopUpDialog open={topUpOpen} onOpenChange={setTopUpOpen} />

      {tryOut && (
        // One line on phones (the phone check, 11 Nov: about 122 px of a short screen); the wallet
        // sentence shows from 640 px.
        <div role="status" className="mx-4 mt-3 flex items-center gap-3 rounded-md bg-brand-soft px-4 py-2 text-sm text-foreground md:mx-8">
          <p className="min-w-0 flex-1">
            Guest{tryOutLeft !== null ? `: ${tryOutLeft} of ${TRY_OUT_MESSAGES} messages left` : ""}.
            <span className="hidden sm:inline">
              {" "}Guests have no wallet, so nothing is paid.
            </span>
          </p>
          <Button size="sm" variant="outline" className="w-fit shrink-0" onClick={leaveTryOut}>
            Connect a wallet
          </Button>
        </div>
      )}

      {sessionOff && wallet && (
        <div role="status" className="mx-4 mt-3 flex items-center gap-3 rounded-md bg-warning-soft px-4 py-2.5 text-sm text-foreground md:mx-8">
          <KeyRoundIcon className="size-4 shrink-0 text-warning" />
          <p className="min-w-0 flex-1">
            {wallet.session.revoked ? `You revoked ${name}'s wallet session.` : `${name}'s wallet session has ended.`} It can chat, but can&apos;t pay until you grant a new one.
          </p>
          <Link href={mindHref(mindId, "wallet")} className="shrink-0 rounded-sm font-semibold text-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus">
            Open Wallet
          </Link>
        </div>
      )}

      <div className="relative min-h-0 flex-1">
        {/* A faint lime glow behind a new chat (Ancung, 11 Nov, like Gemini's), the one accent. */}
        <div
          aria-hidden
          className={cn(
            "pointer-events-none absolute inset-0 transition-opacity duration-500 ease-out motion-reduce:transition-none",
            centered && "animate-in fade-in-0 duration-700 motion-reduce:animate-none",
            centered ? "opacity-100" : "opacity-0"
          )}
          style={{ background: "radial-gradient(ellipse 55% 45% at 50% 52%, color-mix(in oklab, var(--brand) 9%, transparent), transparent 70%)" }}
        />
        {/* The scroll area runs to the bottom of the screen and the composer floats over it, so the
            scrollbar reaches the bottom like Claude's (Ancung, 10 Nov). The text still fades under the
            header and into the composer (Ancung, 9 Nov, like Gemini), now with overlays in the page
            colour instead of a mask, which hid the scrollbar's ends too. They stop short of the
            scrollbar. The content keeps room at the end for the composer. */}
        <div
          ref={scrollRef}
          onScroll={onScroll}
          className="relative h-full overflow-y-auto overscroll-contain"
        >
          <div
            className="mx-auto flex min-h-full w-full max-w-[804px] flex-col gap-5 px-4 pt-6 md:px-10"
            style={{ paddingBottom: centered ? 32 : composerHeight + 32 }}
          >
            {notFound ? (
              <Centered>
                <p className="text-sm text-muted-foreground">This chat is no longer available.</p>
                <Button variant="outline" nativeButton={false} render={<Link href={mindHref(mindId, "chat")} />}>
                  Start a new chat
                </Button>
              </Centered>
            ) : thread.isError && shown.length === 0 ? (
              <Centered>
                <p className="text-sm text-muted-foreground">Could not load this chat. Check your connection and try again.</p>
                <Button variant="outline" onClick={() => void thread.refetch()}>
                  Try again
                </Button>
              </Centered>
            ) : thread.isPending && threadId && shown.length === 0 ? (
              <ThreadSkeleton />
            ) : isNew ? (
              <FirstChat
                name={name}
                templateId={templateId}
                limit={caps}
                disabled={busy || !mind}
                onPick={(text) => send(text, null)}
                slotRef={slotRef}
                slotHeight={slotHeight}
              />
            ) : (
              <>
                {thread.hasNextPage && (
                  <Button variant="ghost" size="sm" className="self-center" disabled={thread.isFetchingNextPage} onClick={() => void thread.fetchNextPage()}>
                    Show earlier messages
                  </Button>
                )}
                {shown.map((s, i) => (
                  <Fragment key={s.key}>
                    {dayLabel(s.createdAt, i > 0 ? shown[i - 1].createdAt : null) && (
                      <p className="text-xs font-medium text-muted-foreground">{dayLabel(s.createdAt, i > 0 ? shown[i - 1].createdAt : null)}</p>
                    )}
                    <div
                      ref={i === shown.length - 1 ? lastRef : undefined}
                      className="flex flex-col gap-5"
                      // Room below the pinned turn so it can sit at the top (16 above it, 48 of padding below).
                      style={pinned && i === shown.length - 1 && viewHeight ? { minHeight: viewHeight - composerHeight - 32 - pinGap() } : undefined}
                    >
                    <TurnView
                      last={i === shown.length - 1}
                      mindId={mindId}
                      name={name}
                      templateId={templateId}
                      turn={s}
                      busy={busy}
                      onRetry={() => s.message && send(s.message, threadId ?? activeHere?.threadId ?? null)}
                      wallet={wallet}
                      answering={activeHere?.answer ?? null}
                      onAnswer={(step, action) =>
                        s.view.runId &&
                        resume({ runId: s.view.runId, threadId: threadId ?? s.view.threadId, toolCallId: step.toolCallId, action, tool: step.tool, args: step.args })
                      }
                    />
                    </div>
                  </Fragment>
                ))}
              </>
            )}
          </div>
        </div>
        <div aria-hidden className="pointer-events-none absolute top-0 right-4 left-0 h-6 bg-gradient-to-b from-background to-transparent" />
        {!atBottom && (
          <Button
            size="sm"
            variant="secondary"
            className="absolute left-1/2 z-10 -translate-x-1/2 cursor-pointer shadow-sm animate-in fade-in-0 duration-150 motion-reduce:animate-none"
            style={{ bottom: composerHeight + 12 }}
            onClick={toBottom}
          >
            <ArrowDownIcon />
            Latest
          </Button>
        )}
        {/* The composer, floating at the bottom over a fade into the page colour. */}
        <div
          ref={composerRef}
          className={cn(
            "pointer-events-none absolute inset-x-0 bottom-0 pt-12",
            glide && "transition-transform duration-500 ease-drawer motion-reduce:transition-none"
          )}
          style={centered && lift ? { transform: `translateY(-${lift}px)` } : undefined}
        >
          {/* The fade stops short of the scrollbar; the composer itself stays centred. A new chat
              has nothing under it to fade. */}
          <div
            aria-hidden
            className={cn(
              "absolute inset-y-0 right-4 left-0 bg-gradient-to-t from-background from-60% to-transparent transition-opacity duration-300",
              centered && "opacity-0"
            )}
          />
          <div
            ref={composerBox}
            className={cn(
              "pointer-events-auto relative mx-auto w-full max-w-[804px] px-4 pb-4 md:px-10 md:pb-5",
              // In a new chat it comes in with the greeting, after the intro (FirstChat).
              centered && "animate-in fade-in-0 slide-in-from-bottom-2 delay-[240ms] duration-500 ease-out fill-mode-both motion-reduce:animate-none"
            )}
          >
            {outOfMessages && (
              // T1.5: one clear way forward once the try-out's messages are used up.
              <div className="mb-3 flex flex-col items-start gap-2 rounded-lg border border-border bg-surface p-4">
                <p className="text-[15px] font-semibold text-foreground">That&apos;s the end of your guest session</p>
                <p className="text-sm text-muted-foreground">
                  You&apos;ve used all {TRY_OUT_MESSAGES} messages. Connect a wallet to keep going with your own Mind, wallet and limits. This guest session is deleted after 7 days.
                </p>
                <Button size="sm" onClick={leaveTryOut}>
                  Connect a wallet
                </Button>
              </div>
            )}
            {credits && !outOfMessages && (
              <div role="status" className="mb-3 flex items-center gap-3 rounded-lg border border-border bg-surface px-4 py-3 text-sm text-foreground">
                <CoinsIcon className="size-4 shrink-0 text-muted-foreground" />
                <p className="min-w-0 flex-1">{credits.line}</p>
                {credits.topUp ? (
                  <Button size="sm" className="shrink-0" onClick={() => setTopUpOpen(true)}>{credits.action}</Button>
                ) : (
                  <Link href={mindHref(mindId, "credits")} className="shrink-0 rounded-sm font-semibold outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus">
                    {credits.action}
                  </Link>
                )}
              </div>
            )}
            <Composer
              name={name}
              busy={busy}
              note={outOfMessages ? "Connect a wallet to send more messages." : tryOut ? "Guests have no wallet, so nothing is paid." : composerNote(name, sessionOff)}
              locked={outOfMessages ? "Guest session finished" : undefined}
              onSend={(text) => send(text, threadId)}
              onStop={stop}
              stopping={stopping}
              draftKey={`hellofugu.draft.${mindId}.${threadId ?? "new"}`}
              // A new chat shows them as chips under the box already.
              hints={isNew ? [] : introFor(templateId, null, null).suggestions}
            />
          </div>
        </div>
      </div>
    </div>
      {/* Opens and closes like the app's sidebar (Ancung, 10 Nov): the width slides 0 <-> 360 px
          (ease-in-out, 200 ms) and the panel fades, while the chat narrows or widens with it.
          No slide on the first paint, only after a click. */}
      <aside
        aria-hidden={!liveOpen}
        className={cn(
          "relative hidden shrink-0 overflow-hidden xl:block",
          liveOpen ? "w-[360px]" : "w-0",
          liveAnimate && "transition-[width] duration-200 ease-in-out motion-reduce:transition-none"
        )}
      >
        <div
          inert={!liveOpen}
          className={cn(
            "absolute inset-y-0 left-0 flex w-[360px] border-l border-border transition-opacity duration-150 ease-out motion-reduce:transition-none",
            liveOpen ? "opacity-100 delay-50" : "opacity-0"
          )}
        >
          {/* Only made on screens wide enough to show it (1280 px): below that the panel is hidden,
              and it still fetched the history, laid out the graph and readied its entrance on
              every chat page (Ancung, 11 Nov: no animating what a phone doesn't show). Phones and
              tablets make it only when the drawer or sheet opens. */}
          {wide && <LiveView mindId={mindId} active={activeHere ?? null} className="w-full p-5" />}
        </div>
      </aside>
      <Drawer open={liveDrawer} onOpenChange={setLiveDrawer} showSwipeHandle>
        <DrawerContent style={{ ["--drawer-height" as string]: "85dvh" }} className="md:hidden">
          <DrawerTitle className="sr-only">Live view</DrawerTitle>
          {liveDrawer && <LiveView mindId={mindId} active={activeHere ?? null} className="min-h-0 flex-1 px-4 pt-2 pb-[max(1.5rem,env(safe-area-inset-bottom))]" />}
        </DrawerContent>
      </Drawer>
      <Sheet open={liveSheet} onOpenChange={setLiveSheet}>
        <SheetContent side="right" className="w-full p-5 pt-12 sm:max-w-[400px]!">
          <SheetTitle className="sr-only">Live view</SheetTitle>
          {liveSheet && <LiveView mindId={mindId} active={activeHere ?? null} className="h-full" />}
        </SheetContent>
      </Sheet>
    </div>
  )
}
