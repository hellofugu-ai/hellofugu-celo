"use client"

import { cn } from "cn"

export type SetupStep = "wallet" | "funds" | "limits" | "identity" | "done"

const STEPS: { id: Exclude<SetupStep, "done">; name: string; optional?: boolean }[] = [
  { id: "wallet", name: "Wallet" },
  { id: "funds", name: "Funds" },
  { id: "limits", name: "Limits" },
  { id: "identity", name: "Identity", optional: true },
]

/**
 * The four steps of Connect a wallet, shown from the start so the owner knows how long it lasts (Ancung, 5 Dec: with no
 * stepper it was unclear when the forms would end). A bar per step, filled up to the current one. From 768 px every
 * step is named; on phones only the current one, since four names don't fit beside the drawer's edges.
 */
export function SetupStepper({ current }: { current: SetupStep }) {
  const at = current === "done" ? STEPS.length : STEPS.findIndex((s) => s.id === current)
  const now = STEPS[Math.min(at, STEPS.length - 1)]
  return (
    <div className="flex flex-col gap-2 md:pr-8">
      <ol className="grid grid-cols-4 gap-1.5" aria-label="Setup steps">
        {STEPS.map((s, i) => (
          <li key={s.id} className="flex min-w-0 flex-col gap-2" aria-current={i === at ? "step" : undefined}>
            <span className="h-1 overflow-hidden rounded-full bg-muted">
              <span
                className={cn(
                  "block h-full origin-left rounded-full bg-primary transition-transform duration-300 ease-in-out motion-reduce:transition-none",
                  i <= at ? "scale-x-100" : "scale-x-0"
                )}
              />
            </span>
            {/* "(optional)" on a second line under the name (Ancung, 5 Dec 2026). */}
            <span className={cn("hidden flex-col text-xs md:flex", i === at ? "font-medium text-foreground" : "text-muted-foreground")}>
              <span className="truncate">{s.name}</span>
              {s.optional ? <span className="truncate text-[11px] font-normal text-tertiary-foreground">(optional)</span> : null}
            </span>
          </li>
        ))}
      </ol>
      {current !== "done" ? (
        <p className="text-xs font-medium text-foreground md:hidden" aria-hidden>
          {now.name}
          {now.optional ? <span className="font-normal text-tertiary-foreground"> (optional)</span> : null}
        </p>
      ) : null}
    </div>
  )
}
