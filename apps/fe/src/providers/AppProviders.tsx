"use client"

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { ThemeProvider } from "next-themes"
import { useState, type ReactNode } from "react"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { WalletProvider } from "@/providers/WalletProvider"
// Starts listening for Back/Forward on every page, before any Mind page loads (MindGate reads it).
import "@/lib/historyNav"

export function AppProviders({ children }: { children: ReactNode }) {
  // One client per browser tab; useState keeps it stable across renders.
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: 1 } } })
  )

  return (
    // Theme: System by default, Light or Dark from the account menu (design N1.8).
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <QueryClientProvider client={queryClient}>
        <WalletProvider>
          <TooltipProvider>
            {children}
            <Toaster />
          </TooltipProvider>
        </WalletProvider>
      </QueryClientProvider>
    </ThemeProvider>
  )
}
