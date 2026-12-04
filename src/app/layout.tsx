import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const jetbrains = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains",
  display: "swap",
});

export const metadata: Metadata = {
  title: "RangeLens — Solana CLMM Risk Workbench & Slippage Auditor",
  description:
    "Institutional concentrated-liquidity simulator, cross-DEX fee comparator, and wallet execution-quality auditor for Solana. Powered by CoinGecko Analyst API and live Solana Mainnet binary account decoding.",
  icons: {
    icon: "/icon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrains.variable}`}>
      <body className="min-h-screen bg-[#07090E] font-sans text-slate-100 antialiased selection:bg-cobalt-500/30">
        {children}
      </body>
    </html>
  );
}
