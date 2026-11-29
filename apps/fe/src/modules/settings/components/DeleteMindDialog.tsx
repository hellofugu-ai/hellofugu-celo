"use client"

import { useMutation, useQueryClient } from "@tanstack/react-query"
import { InfoIcon, TriangleAlertIcon } from "lucide-react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Spinner } from "@/components/elements/Spinner"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { isApiCode } from "@/lib/api"
import { mindKeys } from "@/lib/queryKeys"
import { rememberLeftMinds } from "@/modules/auth/data/leftMinds"
import { mindsApi } from "@/modules/minds/api"
import type { ApiWallet } from "@/modules/wallet/api"

/**
 * Delete a Mind (M1.4): `DELETE /minds/{id}`, then the Mind is remembered as left (so Back doesn't
 * 404) and the app goes to `/`. The wallet is the owner's own Altana wallet: deleting the Mind only
 * drops the session key HelloFugu held for it, so nothing in the wallet is lost.
 */
function useDeleteMind(mindId: string, name: string) {
  const queryClient = useQueryClient()
  const router = useRouter()
  return useMutation({
    mutationFn: () => mindsApi.remove(mindId),
    onSuccess: async () => {
      // Back to this Mind's pages should land on the newest Mind, not a 404 (MindGate).
      rememberLeftMinds([mindId])
      toast.success(`${name} was deleted`)
      await queryClient.invalidateQueries({ queryKey: mindKeys.all })
      router.replace("/")
    },
    onError: (err) => {
      toast.error(`Could not delete ${name}`, {
        description: isApiCode(err, "demo_not_allowed") ? "A guest Mind can't be deleted." : "Please try again later.",
      })
    },
  })
}

export function DeleteMindDialog({
  mindId,
  name,
  wallet,
  tryOut,
  open,
  onOpenChange,
}: {
  mindId: string
  name: string
  wallet: ApiWallet | null | undefined
  tryOut: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const remove = useDeleteMind(mindId, name)

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (remove.isPending) return
        onOpenChange(next)
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete {name}?</DialogTitle>
          <DialogDescription>
            {name}, its chats, memory and Autopilot jobs are removed. This can&apos;t be undone.
          </DialogDescription>
        </DialogHeader>
        <ul className="flex flex-col gap-2 rounded-md bg-muted p-3 text-[13px] text-foreground">
          {!tryOut && wallet && (
            <li className="flex gap-2">
              <InfoIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              The wallet stays yours, and nothing in it is lost. HelloFugu drops the session key it held for {name}.
            </li>
          )}
          <li className="flex gap-2">
            <InfoIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            Past payments stay visible on the chain&apos;s explorer.
          </li>
          <li className="flex gap-2">
            <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-warning" />
            {name} can&apos;t be brought back.
          </li>
        </ul>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={remove.isPending}>
            Keep {name}
          </Button>
          <Button variant="destructive" onClick={() => remove.mutate()} disabled={remove.isPending}>
            {remove.isPending && <Spinner />}
            Delete {name}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
