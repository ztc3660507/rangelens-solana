"use client";

import React, { useEffect, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ExternalLink,
  Search,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import type { ApiTraceEntry, WalletAuditReport } from "@/lib/types";

interface Props {
  connectedWallet: string | null;
  onTracesUpdate: (traces: ApiTraceEntry[]) => void;
}

function fmtUsd(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "—";
  const sign = v < 0 ? "-" : "";
  const abs = Math.abs(v);
  if (abs >= 1_000_000_000) return `${sign}$${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}K`;
  return `${sign}$${abs.toFixed(2)}`;
}

function shortAddr(a: string): string {
  return a.length > 12 ? `${a.slice(0, 6)}...${a.slice(-4)}` : a;
}

export function WalletAuditTab({ connectedWallet, onTracesUpdate }: Props) {
  const [addressInput, setAddressInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<WalletAuditReport | null>(null);

  async function runAudit(target: string) {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/wallet-audit?address=${encodeURIComponent(target)}`
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Audit failed");
      setReport(data.report);
      setAddressInput(data.report.walletAddress);
      if (data.traces) onTracesUpdate(data.traces);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to audit wallet");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!report) {
      runAudit(connectedWallet || "sample");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const maxVenueVol = Math.max(
    ...(report?.venueBreakdown.map((v) => v.volumeUsd) ?? [1]),
    1
  );

  return (
    <div className="space-y-5">
      {/* Search / Control Header */}
      <div className="rounded-xl border border-white/[0.08] bg-[#0D111B] p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Solana Wallet Execution-Quality &amp; Hidden Slippage Auditor
            </h2>
            <p className="text-xs text-slate-400">
              Cross-references real CoinGecko wallet swaps against timestamp-matched 5-minute pool OHLCV mid-prices &amp; Solana RPC balance.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {connectedWallet && (
              <button
                onClick={() => runAudit(connectedWallet)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-cobalt-500/40 bg-cobalt-500/15 px-3 py-1.5 text-xs font-medium text-cobalt-400 transition hover:bg-cobalt-500/25"
              >
                <Wallet className="h-3.5 w-3.5" />
                Audit Connected Phantom
              </button>
            )}
            <button
              onClick={() => runAudit("sample")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-white/[0.08]"
            >
              <Activity className="h-3.5 w-3.5 text-ice-400" />
              Load Live Active Orca Trader
            </button>
          </div>
        </div>

        <form
          className="mt-3 flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (addressInput.trim()) runAudit(addressInput.trim());
          }}
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={addressInput}
              onChange={(e) => setAddressInput(e.target.value)}
              placeholder="Paste any Solana Base58 wallet address..."
              className="w-full rounded-lg border border-white/[0.1] bg-[#07090E] py-2 pl-9 pr-3 font-mono text-xs text-slate-100 placeholder-slate-500 focus:border-cobalt-500 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="rounded-lg bg-cobalt-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-cobalt-500 disabled:opacity-50"
          >
            {loading ? "Auditing Swaps..." : "Run Execution Audit"}
          </button>
        </form>

        {error && (
          <div className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {error}
          </div>
        )}
      </div>

      {report && (
        <>
          {/* KPI Grid */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <div className="rounded-xl border border-white/[0.08] bg-[#0D111B] p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">
                Audited Swap Vol
              </div>
              <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-100">
                {fmtUsd(report.totalVolumeUsd)}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                {report.analyzedTradesCount} swaps ({report.matchedTradesCount} OHLCV-matched)
              </div>
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-[#0D111B] p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">
                Hidden Slippage Drag
              </div>
              <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-rose-400">
                {fmtUsd(report.totalHiddenSlippageUsd)}
              </div>
              <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                Avg {report.weightedAvgSlippageBps >= 0 ? "+" : ""}
                {report.weightedAvgSlippageBps.toFixed(1)} bps
              </div>
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-[#0D111B] p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">
                Toxic / Anomalous Fills
              </div>
              <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-amber-400">
                {report.toxicFillsCount}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                ≥ 80 bps adverse or flagged
              </div>
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-[#0D111B] p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">
                CoinGecko Realized PnL
              </div>
              <div
                className={`mt-1 font-mono text-lg font-semibold tabular-nums ${
                  (report.realizedPnlUsd ?? 0) >= 0 ? "text-ice-400" : "text-rose-400"
                }`}
              >
                {fmtUsd(report.realizedPnlUsd)}
              </div>
              <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                Unrealized: {fmtUsd(report.unrealizedPnlUsd)}
              </div>
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-[#0D111B] p-3.5">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">
                On-Chain SOL Balance
              </div>
              <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-100">
                {report.solBalance != null ? `${report.solBalance.toFixed(3)} SOL` : "—"}
              </div>
              <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                Slot {report.solanaSlot ? `#${report.solanaSlot.toLocaleString()}` : "—"}
              </div>
            </div>
          </div>

          {/* Venue Breakdown */}
          {report.venueBreakdown.length > 0 && (
            <div className="rounded-xl border border-white/[0.08] bg-[#0D111B] p-4">
              <h3 className="text-sm font-semibold text-slate-100">
                Execution Breakdown by Solana DEX Venue
              </h3>
              <div className="mt-3 space-y-2.5">
                {report.venueBreakdown.map((v) => {
                  const pct = Math.max(4, (v.volumeUsd / maxVenueVol) * 100);
                  return (
                    <div key={v.dex} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-mono uppercase text-slate-200">
                          {v.dex} · {v.trades} fills
                        </span>
                        <span className="font-mono tabular-nums text-slate-400">
                          {fmtUsd(v.volumeUsd)} ·{" "}
                          <span
                            className={
                              v.avgSlippageBps > 40 ? "text-rose-400" : "text-ice-400"
                            }
                          >
                            {v.avgSlippageBps >= 0 ? "+" : ""}
                            {v.avgSlippageBps.toFixed(1)} bps
                          </span>
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.05]">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-cobalt-600 to-ice-400"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Trade Audit Table */}
          <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0D111B]">
            <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3">
              <h3 className="text-sm font-semibold text-slate-100">
                Recent Swaps Audit Ledger ({shortAddr(report.walletAddress)})
              </h3>
              <span className="text-[11px] text-slate-500">
                Data by CoinGecko API + Solana Mainnet RPC
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/[0.06] bg-[#090C14] text-[11px] uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5">Time (UTC)</th>
                    <th className="px-4 py-2.5">Venue</th>
                    <th className="px-4 py-2.5">Side</th>
                    <th className="px-4 py-2.5 text-right">Volume</th>
                    <th className="px-4 py-2.5 text-right">Exec Price</th>
                    <th className="px-4 py-2.5 text-right">OHLCV Mid</th>
                    <th className="px-4 py-2.5 text-right">Slippage</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">Tx</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05] font-mono tabular-nums">
                  {[...report.trades]
                    .sort((a, b) => {
                      const am = a.slippageBps != null ? 1 : 0;
                      const bm = b.slippageBps != null ? 1 : 0;
                      if (bm !== am) return bm - am;
                      return b.unixTime - a.unixTime;
                    })
                    .slice(0, 20)
                    .map((t) => (
                    <tr key={t.id} className="hover:bg-white/[0.02]">
                      <td className="whitespace-nowrap px-4 py-2.5 text-slate-400">
                        {t.timestamp.replace("T", " ").slice(5, 16)}
                      </td>
                      <td className="px-4 py-2.5 uppercase text-slate-200">{t.poolDex}</td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                            t.kind === "buy"
                              ? "bg-ice-500/15 text-ice-400"
                              : "bg-rose-500/15 text-rose-400"
                          }`}
                        >
                          {t.kind}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right text-slate-100">
                        {fmtUsd(t.volumeUsd)}
                      </td>
                      <td className="px-4 py-2.5 text-right text-slate-300">
                        {t.executionPriceUsd >= 1
                          ? `$${t.executionPriceUsd.toFixed(3)}`
                          : `$${t.executionPriceUsd.toFixed(5)}`}
                      </td>
                      <td className="px-4 py-2.5 text-right text-slate-400">
                        {t.benchmarkPriceUsd != null
                          ? t.benchmarkPriceUsd >= 1
                            ? `$${t.benchmarkPriceUsd.toFixed(3)}`
                            : `$${t.benchmarkPriceUsd.toFixed(5)}`
                          : "—"}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right ${
                          t.slippageBps == null
                            ? "text-slate-500"
                            : t.slippageBps >= 80
                            ? "text-rose-400"
                            : t.slippageBps >= 30
                            ? "text-amber-400"
                            : "text-ice-400"
                        }`}
                      >
                        {t.slippageBps != null
                          ? `${t.slippageBps >= 0 ? "+" : ""}${t.slippageBps.toFixed(1)} bps`
                          : "—"}
                      </td>
                      <td className="px-4 py-2.5 font-sans">
                        {t.severity === "toxic" ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2 py-0.5 text-[10px] font-medium text-rose-300">
                            <AlertTriangle className="h-3 w-3" /> Toxic
                          </span>
                        ) : t.severity === "elevated" ? (
                          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-300">
                            Elevated
                          </span>
                        ) : t.severity === "optimal" ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-ice-500/15 px-2 py-0.5 text-[10px] font-medium text-ice-300">
                            <ShieldCheck className="h-3 w-3" /> Optimal
                          </span>
                        ) : t.severity === "normal" ? (
                          <span className="rounded-full bg-white/[0.07] px-2 py-0.5 text-[10px] text-slate-300">
                            Normal
                          </span>
                        ) : (
                          <span className="text-[10px] text-slate-500">Unmatched</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {t.txHash && (
                          <a
                            href={`https://solscan.io/tx/${t.txHash}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-cobalt-400 hover:text-cobalt-300"
                          >
                            Solscan <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </td>
                    </tr>
                  ))}
                  {report.trades.length === 0 && (
                    <tr>
                      <td colSpan={9} className="px-4 py-8 text-center font-sans text-slate-400">
                        No recent Solana DEX swaps found for this wallet. Try clicking &ldquo;Load Live Active Orca Trader&rdquo;.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
