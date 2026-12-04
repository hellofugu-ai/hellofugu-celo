import type { Metadata } from "next"
import type { ReactNode } from "react"
import { Geist, Geist_Mono, Outfit } from "next/font/google"
import { cn } from "@/lib/utils"
import { AppProviders } from "@/providers/AppProviders"
import "@/styles/globals.css"

const geist = Geist({ subsets: ["latin"], variable: "--font-geist-sans" })
// Mono is only for wallet addresses (design rule).
const outfit = Outfit({ subsets: ["latin"], weight: ["500", "600", "700"], variable: "--font-outfit" })
const geistMono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono" })

export const metadata: Metadata = {
  title: { default: "HelloFugu", template: "%s | HelloFugu" },
  description: "AI helpers with their own wallet and spending limits you control.",
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className={cn("font-sans", geist.variable, geistMono.variable, outfit.variable)}>
      <body>
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  )
}
