"use client"

import { useQuery } from "@tanstack/react-query"
import type { Address } from "viem"
import { ResponsiveDialog } from "@/components/elements/ResponsiveDialog"
import { Skeleton } from "@/components/ui/skeleton"
import { creditsApi } from "@/modules/wallet/api"
import { TopUpPanel } from "@/modules/credits/components/TopUpPanel"

/** The owner's credits and free prompts (`GET /v1/credits`), shared by the chat, Credits and this dialog. */
export function useCredits() {
  return useQuery({ queryKey: ["credits", "status"], queryFn: creditsApi.status, refetchInterval: 15_000 })
}

/** "You have insufficient credits. Top up here": the top-up panel in place, without leaving the chat. */
export function TopUpDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const q = useCredits()
  const c = q.data?.credits
  return (
    <ResponsiveDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Top up your credits"
      description={c ? `You have $${c.balanceUsd} in credits. Each reply is paid from them, at the model's token price.` : "Each reply is paid from your credits, at the model's token price."}
    >
      {c ? <TopUpPanel compact account={c.account as Address} contract={c.contract as Address} onDone={() => onOpenChange(false)} /> : q.isError ? <p className="text-sm text-muted-foreground">Your credits could not be read. Please try again later.</p> : <Skeleton className="h-64 w-full" />}
    </ResponsiveDialog>
  )
}
