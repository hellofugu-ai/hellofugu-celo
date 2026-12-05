"use client"

import { ArrowUpIcon, SquareIcon } from "lucide-react"
import { useEffect, useRef, useState, type KeyboardEvent } from "react"
import { Spinner } from "@/components/elements/Spinner"
import { Button } from "@/components/ui/button"
import { readPref, writePref } from "@/lib/storage"
import { MEDIA, matches, prefersReducedMotion } from "@/lib/media"

/**
 * The message box (C1.1). Enter sends, Shift+Enter adds a line. While the Mind replies, the send
 * button becomes Stop (#121), like Claude and ChatGPT.
 */
export function Composer({
  name,
  busy,
  note,
  onSend,
  onStop,
  stopping = false,
  draftKey,
  locked,
  hints = [],
}: {
  name: string
  busy: boolean
  note: string
  onSend: (message: string) => void
  /** Stops the reply in progress; without it the button just waits. */
  onStop?: () => void
  /** Stop was pressed; the button waits for the run to end. */
  stopping?: boolean
  /** Where the unsent text is kept on this device, one per chat (Ancung, 10 Nov, like Claude). */
  draftKey?: string
  /** Why nothing can be sent (a try-out with no messages left, T1.5): the box shows this and locks. */
  locked?: string
  /** Things to ask, shown in turn in the empty box (the Mind's suggestions). */
  hints?: string[]
}) {
  const [value, setValue] = useState("")
  const input = useRef<HTMLTextAreaElement>(null)
  // The unsent text stays per chat: leave a chat and come back, it is still there.
  useEffect(() => {
    const saved = draftKey ? (readPref(draftKey) ?? "") : ""
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once per chat from this device
    setValue(saved)
    // Opening a chat puts the cursor in the box, at the end of any draft, like Claude and ChatGPT
    // (Ancung, 11 Nov). Not on touch screens: it would pop the keyboard over half the chat.
    const box = input.current
    if (!box || locked || matches(MEDIA.coarse)) return
    const frame = requestAnimationFrame(() => {
      box.focus({ preventScroll: true })
      box.setSelectionRange(box.value.length, box.value.length)
    })
    return () => cancelAnimationFrame(frame)
    // Only when the chat changes, not on every lock change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey])
  const change = (next: string) => {
    setValue(next)
    if (!draftKey) return
    writePref(draftKey, next.trim() ? next : null)
  }
  const message = value.trim()
  const canSend = !busy && !locked && message.length > 0

  // The empty box takes turns between "Message {name}" and things to ask, every 4 s, each line rising in (Ancung,
  // 5 Dec 2026, after cult-ui's prompt composer, without its gradients and shader). Only while nothing is typed and
  // nothing runs; reduced motion keeps "Message {name}".
  const lines = [`Message ${name}`, ...hints.map((h) => `Try “${h}”`)]
  const [hint, setHint] = useState(0)
  const cycling = lines.length > 1 && !value && !busy && !locked
  useEffect(() => {
    if (!cycling || prefersReducedMotion()) return
    const t = setInterval(() => setHint((i) => (i + 1) % lines.length), 4000)
    return () => clearInterval(t)
  }, [cycling, lines.length])
  const shownHint = cycling ? lines[hint % lines.length] : null

  function send() {
    if (!canSend) return
    onSend(message)
    change("")
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      send()
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        send()
      }}
      className="flex w-full flex-col gap-2"
    >
      {/* Idle, a brand light goes round the border; while the Mind replies, the inside lights up from right to left
          (globals.css .composer-ring; Ancung, 5 Dec 2026). */}
      <div className="composer-ring" data-busy={busy} data-locked={Boolean(locked)}>
      <div className="relative flex w-full items-end gap-2 rounded-[24px] bg-surface py-2 pr-2 pl-[18px]">
        <div aria-hidden className="composer-glow"><i /><i /></div>
        <div aria-hidden className="composer-frost" />
        <label htmlFor="chat-message" className="sr-only">
          Message {name}
        </label>
        <div className="relative z-10 min-w-0 flex-1">
        <textarea
          ref={input}
          id="chat-message"
          value={value}
          onChange={(e) => change(e.target.value)}
          onKeyDown={onKeyDown}
          rows={1}
          maxLength={4000}
          placeholder={shownHint ? "" : (locked ?? (stopping ? "Stopping..." : busy ? `${name} is replying` : `Message ${name}`))}
          disabled={Boolean(locked)}
          className="block field-sizing-content max-h-40 min-h-10 w-full resize-none bg-transparent py-2 text-base leading-6 text-foreground outline-none placeholder:text-tertiary-foreground md:text-[15px]"
        />
        {shownHint ? (
          <span aria-hidden className="pointer-events-none absolute inset-x-0 top-2 overflow-hidden text-base leading-6 text-tertiary-foreground md:text-[15px]">
            <span key={hint} className="block truncate animate-in fade-in-0 slide-in-from-bottom-2 duration-500 ease-out motion-reduce:animate-none">{shownHint}</span>
          </span>
        ) : null}
        </div>
        {busy && onStop ? (
          <Button type="button" size="icon" className="relative z-10" onClick={onStop} disabled={stopping} aria-label={stopping ? "Stopping" : `Stop ${name}'s reply`} title={stopping ? "Stopping" : "Stop"}>
            {stopping ? <Spinner /> : <SquareIcon className="fill-current" />}
          </Button>
        ) : (
          <Button type="submit" size="icon" className="relative z-10" disabled={!canSend} aria-label="Send">
            <ArrowUpIcon />
          </Button>
        )}
      </div>
      </div>
      <p className="text-center text-xs text-muted-foreground">{note}</p>
    </form>
  )
}
