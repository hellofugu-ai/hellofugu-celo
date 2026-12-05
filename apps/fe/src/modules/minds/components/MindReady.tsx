"use client"

import Image from "next/image"
import Link, { useLinkStatus } from "next/link"
import { CheckIcon, FingerprintIcon, MessageCircleIcon } from "lucide-react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/elements/Spinner"
import { mindHref } from "@/components/layout/nav"
import { templateAvatar } from "@/modules/minds/data/minds"
import { useMindWallet } from "@/modules/minds/hooks/useMinds"
import { ConnectWalletDialog } from "@/modules/wallet/components/ConnectWalletDialog"
import { capsText } from "@/modules/wallet/data/checks"

/**
 * L3.5, step 2 of 2: the Mind exists and can chat. Connecting a wallet is optional here: the owner can connect an
 * Altana wallet (a passkey) and grant the Mind a session now, or later in Wallet. Then straight into the chat.
 */
export function MindReady({ mindId, name, templateId }: { mindId: string; name: string; templateId: string }) {
  const [connect, setConnect] = useState(false)
  // Read back after the dialog stores the session, so what it says comes from the wallet, not the form.
  const wallet = useMindWallet(mindId).data
  const caps = capsText(wallet)

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-background px-6 py-12 text-center">
      <span className="relative size-28 overflow-hidden rounded-full bg-muted animate-in fade-in-0 zoom-in-90 duration-500 ease-out motion-reduce:animate-none md:size-32">
        <Image src={templateAvatar(templateId)} alt="" fill sizes="128px" quality={90} className="object-cover" priority />
      </span>
      <div className="flex max-w-md flex-col gap-2 animate-in fade-in-0 slide-in-from-bottom-2 duration-500 ease-out motion-reduce:animate-none">
        <h1 className="text-[30px] leading-tight font-medium tracking-tight text-foreground md:text-[40px]">{name} is ready</h1>
        <p className="text-[15px] text-muted-foreground md:text-base">
          {wallet
            ? `${name} pays from your wallet only inside the session you granted${caps ? `: up to ${caps} a day` : ""}, and asks you before every payment.`
            : `${name} can chat right away. To let it pay, connect a wallet you hold with a passkey and grant ${name} a session with daily limits. You can do this now or later in Wallet.`}
        </p>
      </div>
      {wallet ? (
        <p className="flex items-center gap-1.5 rounded-full bg-success-soft px-3 py-1.5 text-[13px] font-medium text-success">
          <CheckIcon className="size-3.5" />
          Limits enforced on chain, where {name} can&apos;t change them
        </p>
      ) : null}
      <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
        {!wallet && (
          <Button variant="outline" onClick={() => setConnect(true)}>
            <FingerprintIcon />
            Connect a wallet
          </Button>
        )}
        <Button nativeButton={false} render={<Link href={mindHref(mindId)} />}>
          <LinkPendingIcon />
          Say hi to {name}
        </Button>
      </div>
      <ConnectWalletDialog mindId={mindId} mindName={name} open={connect} onOpenChange={setConnect} />
    </main>
  )
}

/**
 * The chat icon turns into a spinner while the chat opens. On a first visit the chat page took a few seconds to load
 * and the button gave no sign it was pressed (Ancung, 5 Dec). Same size in both states, so nothing shifts.
 */
function LinkPendingIcon() {
  const { pending } = useLinkStatus()
  return pending ? <Spinner /> : <MessageCircleIcon />
}
