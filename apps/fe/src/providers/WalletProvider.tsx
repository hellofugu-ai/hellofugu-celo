"use client"

// wagmi for the owner's own wallet (sign in, credit top-ups), built for whatever chain the backend runs on.
// Browser wallets that inject an EIP-1193 provider work: MetaMask, Rabby, MiniPay, Valora, Coinbase Wallet.
import { useQuery } from "@tanstack/react-query"
import { createContext, useContext, useMemo, type ReactNode } from "react"
import { WagmiProvider, createConfig, http } from "wagmi"
import { injected } from "wagmi/connectors"
import { chainApi, viemChainOf, type ChainInfo } from "@/lib/chain"

const ChainContext = createContext<ChainInfo | null>(null)

/** The active chain, or null while it loads (or when the backend can't be reached). */
export const useChainInfo = () => useContext(ChainContext)

export function WalletProvider({ children }: { children: ReactNode }) {
  const { data: info, isError, refetch } = useQuery({ queryKey: ["chain"], queryFn: chainApi.get, staleTime: Infinity, retry: 2 })
  const config = useMemo(() => {
    if (!info) return null
    const chain = viemChainOf(info)
    return createConfig({ chains: [chain], connectors: [injected()], transports: { [chain.id]: http(info.rpcUrl) }, ssr: true })
  }, [info])
  // Every screen can use wagmi hooks, so nothing renders until the chain is known.
  if (isError) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-base font-medium">Can&apos;t reach HelloFugu right now.</p>
        <p className="text-sm text-muted-foreground">Nothing was sent or charged. Check the status page, then try again.</p>
        <button type="button" className="text-sm underline" onClick={() => void refetch()}>Try again</button>
      </div>
    )
  }
  if (!config || !info) return <div className="min-h-dvh" aria-busy="true" />
  return (
    <WagmiProvider config={config}>
      <ChainContext.Provider value={info}>{children}</ChainContext.Provider>
    </WagmiProvider>
  )
}
