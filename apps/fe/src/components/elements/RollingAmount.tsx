import { cn } from "cn"

const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"]

/**
 * An amount whose digits roll to the new value when it changes, like an odometer (Ancung, 5 Dec 2026, after cult-ui's
 * rolling number, written here with CSS only): each digit is a column of 0 to 9 moved by `translateY`, keyed from the
 * right so the cents stay the cents when the number grows a digit. The first paint shows the value as is; reduced
 * motion swaps at once. Screen readers get the plain text.
 */
export function RollingAmount({ text, className }: { text: string; className?: string }) {
  const chars = [...text]
  return (
    <span className={cn("inline-flex tabular-nums", className)}>
      <span className="sr-only">{text}</span>
      <span aria-hidden className="inline-flex">
        {chars.map((c, i) => {
          const key = chars.length - i
          const d = DIGITS.indexOf(c)
          if (d < 0) return <span key={`c${key}`}>{c}</span>
          return (
            <span key={`d${key}`} className="relative inline-block h-[1lh] overflow-hidden">
              <span
                className="flex flex-col transition-transform duration-700 ease-out motion-reduce:transition-none"
                style={{ transform: `translateY(calc(${-d} * 1lh))` }}
              >
                {DIGITS.map((n) => (
                  <span key={n} className="h-[1lh]">{n}</span>
                ))}
              </span>
            </span>
          )
        })}
      </span>
    </span>
  )
}
