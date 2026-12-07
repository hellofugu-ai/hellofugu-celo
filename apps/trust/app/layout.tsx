import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Brand } from "./_components/Brand";
import { ThemeToggle } from "./_components/ThemeToggle";
import { themeScript } from "@/lib/theme";
import { TrustTabs } from "./_components/TrustTabs";
import { DOCS_URL, ISSUES_URL, REPO_URL, SITE_URL, STATUS_URL } from "@/lib/site";
import "./globals.css";

const geist = Geist({ subsets: ["latin"], variable: "--font-geist" });
const geistMono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono" });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  // "Trust | HelloFugu" and "FAQ | HelloFugu Trust": one "|" each, like the web app's "Chat | HelloFugu"
  // (Ancung, 13 Nov: two read cluttered).
  title: { default: "Trust | HelloFugu", template: "%s | HelloFugu Trust" },
  description: "What protects your data and funds on HelloFugu, with a link to check each claim yourself.",
  openGraph: { type: "website", siteName: "HelloFugu Trust Center" },
  alternates: { types: { "text/plain": "/llms.txt" } },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${geist.variable} ${geistMono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <div className="trust">
          <header className="topbar">
            <Brand href="/" label="Trust Center" />
            <div className="topbar-links buttons">
              <a className="btn" href={ISSUES_URL}>Report an issue</a>
              <a className="btn" href={STATUS_URL}>Status</a>
              <a className="btn" href={DOCS_URL}>Docs</a>
              <ThemeToggle />
            </div>
          </header>
          {/* Formal and plain (Ancung, 13 Nov: a slogan headline and a glow read too casual for a trust page). */}
          <section className="hero">
            <div className="hero-inner">
              <h1>HelloFugu Trust Center</h1>
              <p>
                How HelloFugu protects user data and funds, with a reference for each control that can be checked independently.
              </p>
              <nav className="hero-links" aria-label="Related documents">
                <a href={`${DOCS_URL}/privacy`}>Privacy</a>
                <a href={`${DOCS_URL}/security`}>Security model</a>
                <a href={`${DOCS_URL}/contracts`}>Transaction receipts</a>
              </nav>
            </div>
          </section>
          <TrustTabs />
          <main className="trust-main">{children}</main>
          <footer className="trust-foot muted small">
            HelloFugu runs on Celo mainnet (since 7 December 2026), built for the Celo "Agents Open for Business" hackathon; it was first tested on Celo Sepolia. Every page is also Markdown: add{" "}
            <code>.md</code> to its path, or read <a href="/llms.txt">llms.txt</a>.
          </footer>
        </div>
      </body>
    </html>
  );
}
