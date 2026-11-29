import type { Metadata } from "next";
import { Geist } from "next/font/google";
import "./globals.css";

const geist = Geist({ subsets: ["latin"], variable: "--font-geist" });

const DESCRIPTION = "Live status of HelloFugu and the services it runs on: NEAR AI Cloud, Celo RPC, the Altana wallet relay, the x402 facilitator, Textile FX and more.";

export const metadata: Metadata = {
  metadataBase: new URL("https://status.hellofugu.xyz"),
  // "Status | HelloFugu", like the web app's "Chat | HelloFugu" (Ancung, 13 Nov).
  title: "Status | HelloFugu",
  description: DESCRIPTION,
  openGraph: { type: "website", siteName: "HelloFugu", url: "/", title: "Status | HelloFugu", description: DESCRIPTION },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={geist.variable}>
      <body>{children}</body>
    </html>
  );
}
