"use client"

import { useTheme } from "next-themes"
import { Toaster as Sonner, type ToasterProps } from "sonner"
import { CircleCheckIcon, InfoIcon, TriangleAlertIcon, CircleAlertIcon, Loader2Icon } from "lucide-react"

/**
 * Toasts as cards (Ancung, 5 Dec 2026, variant D of the toast preview): the surface colour with a soft shadow like the
 * app's cards, a coloured icon with nothing behind it (green done, red failed, amber needs you, grey working), the
 * description quieter than the title, and a pill action. Sonner draws them unstyled; its stacking and swipe stay.
 */
const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme()

  return (
    <Sonner
      theme={theme as ToasterProps["theme"]}
      className="toaster group"
      icons={{
        success: <CircleCheckIcon />,
        info: <InfoIcon />,
        warning: <TriangleAlertIcon />,
        error: <CircleAlertIcon />,
        loading: <Loader2Icon className="animate-spin motion-reduce:animate-none" />,
      }}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            "cn-toast flex w-[var(--width)] items-start gap-2.5 rounded-lg border border-border bg-surface px-4 py-3.5 text-foreground shadow-[0_12px_32px_-8px_rgb(0_0_0/0.18),0_2px_6px_rgb(0_0_0/0.08)]",
          content: "flex min-w-0 flex-1 flex-col [overflow-wrap:anywhere]",
          title: "text-sm leading-snug font-medium",
          description: "mt-0.5 text-[13px] leading-normal text-muted-foreground",
          icon: "relative mt-px flex size-[18px] shrink-0 items-center justify-center [&>svg]:size-[18px] text-muted-foreground",
          success: "[&_[data-icon]]:text-success",
          error: "[&_[data-icon]]:text-danger",
          warning: "[&_[data-icon]]:text-warning",
          info: "[&_[data-icon]]:text-info",
          actionButton: "h-8 shrink-0 self-center rounded-full bg-primary px-3.5 text-[13px] font-medium whitespace-nowrap text-primary-foreground transition-transform duration-150 ease-out active:scale-[0.97] motion-reduce:transition-none",
          cancelButton: "h-8 shrink-0 self-center rounded-full px-3 text-[13px] font-medium whitespace-nowrap text-muted-foreground hover:text-foreground",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
