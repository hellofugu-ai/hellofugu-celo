"use client"

import { useState } from "react"
import { cn } from "cn"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

/** One option: a logo file under `public/logos/` (official marks, sources in `public/logos/SOURCES.md`). */
export type LogoChoice = { value: string; label: string; logo: string; soon?: boolean; note?: string }

/** A 20 px round logo; when the file is missing, the label's first letter in a circle instead of a broken image. */
export function Logo({ src, label, className }: { src: string; label: string; className?: string }) {
  const [broken, setBroken] = useState(false)
  if (broken) {
    return (
      <span aria-hidden className={cn("flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-semibold text-muted-foreground", className)}>
        {label.slice(0, 1)}
      </span>
    )
  }
  // eslint-disable-next-line @next/next/no-img-element -- tiny local SVGs; next/image adds nothing here
  return <img src={src} alt="" aria-hidden width={20} height={20} onError={() => setBroken(true)} className={cn("size-5 shrink-0 object-contain", className)} />
}

/**
 * A dropdown with a logo before each option, in the field and in the list (Axel, 29 Nov 2026: the network and the
 * asset as dropdowns with their logos). The list grows from the field (scale 0.95 to 1 and a fade, 150 ms; out in
 * 100 ms) and the chevron turns; reduced motion keeps only the fade. Options marked `soon` are listed, greyed, with
 * "Coming soon", and cannot be picked. Base UI's list on every device, since the phone's own picker can't show logos.
 */
export function LogoSelect({
  value,
  onChange,
  options,
  "aria-label": ariaLabel,
  className,
}: {
  value: string
  onChange: (value: string) => void
  options: LogoChoice[]
  "aria-label": string
  className?: string
}) {
  const picked = options.find((o) => o.value === value)
  return (
    <Select
      items={options.map((o) => ({ value: o.value, label: o.label }))}
      value={value}
      onValueChange={(v) => {
        if (typeof v === "string" && !options.find((o) => o.value === v)?.soon) onChange(v)
      }}
    >
      <SelectTrigger
        aria-label={ariaLabel}
        className={cn(
          "w-full [&>svg:last-child]:transition-transform [&>svg:last-child]:duration-200 [&>svg:last-child]:ease-out data-popup-open:[&>svg:last-child]:rotate-180 motion-reduce:[&>svg:last-child]:transition-none",
          className,
        )}
      >
        <SelectValue>
          {() =>
            picked ? (
              <span className="flex min-w-0 items-center gap-2.5">
                <Logo src={picked.logo} label={picked.label} />
                <span className="truncate">{picked.label}</span>
              </span>
            ) : null
          }
        </SelectValue>
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} className="motion-reduce:zoom-in-100 motion-reduce:zoom-out-100 motion-reduce:slide-in-from-top-0">
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value} disabled={o.soon} className="py-2.5">
            <span className="flex min-w-0 flex-1 items-center gap-2.5">
              <Logo src={o.logo} label={o.label} />
              <span className="min-w-0 truncate">{o.label}</span>
              {o.soon ? <span className="ml-auto shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">Coming soon</span> : null}
              {!o.soon && o.note ? <span className="ml-auto shrink-0 text-xs text-muted-foreground">{o.note}</span> : null}
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
