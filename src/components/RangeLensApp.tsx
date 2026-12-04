"use client";

import React, { useCallback, useMemo, useState } from "react";
import {
  Activity,
  ArrowUpRight,
  Cpu,
  ExternalLink,
  Layers,
  Link2,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Wallet,
} from "lucide-react";
import { simulateClmmPosition } from "@/lib/clmm-math";
import type {
  ApiTraceEntry,
  ClmmSimResult,
  OhlcvCandle,
  PoolRecord,
  VenueComparisonRow,
} from "@/lib/types";
import { PriceRangeChart } from "./PriceRangeChart";
import { EquityCurveChart } from "./EquityCurveChart";
import { PayoffCurveChart } from "./PayoffCurveChart";
import { WalletAuditTab } from "./WalletAuditTab";
import { BlinksAndTraceTab } from "./BlinksAndTraceTab";

interface Props {
  initialMode: "live" | "snapshot-replay";
  initialSolanaSlot: number;
  initialPools: PoolRecord[];
  initialPool: PoolRecord;
  initialCandles: OhlcvCandle[];
  initialVenueComparison: VenueComparisonRow[];
  initialTraces: ApiTraceEntry[];
}

type ActiveTab = "simulator" | "compare" | "wallet" | "blinks";

declare global {
  interface Window {
    solana?: {
      isPhantom?: boolean;
      connect: () => Promise<{ publicKey: { toString: () => string } }>;
      disconnect: () => Promise<void>;
    };
  }
}

function fmtCompactUsd(n: number): string {
  if (n >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(2)}B`;
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
  return `$${n.toFixed(2)}`;
}

function fmtPrice(v: number): string {
  if (v >= 1000) return `$${v.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  if (v >= 1) return `$${v.toFixed(2)}`;
  return `$${v.toFixed(5)}`;
}

function dexBadgeStyle(dex: PoolRecord["dexVenue"]): string {
  if (dex === "orca") return "bg-ice-500/15 text-ice-400 border-ice-500/30";
  if (dex === "raydium-clmm")
    return "bg-cobalt-500/15 text-cobalt-400 border-cobalt-500/30";
  if (dex === "meteora")
    return "bg-amber-500/15 text-amber-400 border-amber-500/30";
  return "bg-white/[0.08] text-slate-300 border-white/[0.15]";
}

export function RangeLensApp({
  initialMode,
  initialSolanaSlot,
  initialPools,
  initialPool,
  initialCandles,
  initialVenueComparison,
  initialTraces,
}: Props) {
  const [activeTab, setActiveTab] = useState<ActiveTab>("simulator");
  const [mode, setMode] = useState(initialMode);
  const [solanaSlot, setSolanaSlot] = useState(initialSolanaSlot);
  const [pools] = useState<PoolRecord[]>(initialPools);
  const [selectedPool, setSelectedPool] = useState<PoolRecord>(initialPool);
  const [candles, setCandles] = useState<OhlcvCandle[]>(initialCandles);
  const [venueComparison, setVenueComparison] = useState<VenueComparisonRow[]>(
    initialVenueComparison
  );
  const [traces, setTraces] = useState<ApiTraceEntry[]>(initialTraces);
  const [loadingPool, setLoadingPool] = useState(false);

  // Interactive simulator parameters (instant 60fps local recompute!)
  const spotPrice =
    candles[candles.length - 1]?.close || selectedPool.basePriceUsd || 66.5;
  const [depositUsd, setDepositUsd] = useState<number>(10_000);
  const [rangeHalfWidthPct, setRangeHalfWidthPct] = useState<number>(8);
  const [rangeSkewPct, setRangeSkewPct] = useState<number>(0);
  const [days, setDays] = useState<7 | 30>(7);
  const [activeLiquidityFrac, setActiveLiquidityFrac] = useState<number>(0.35);

  // Wallet connect state
  const [connectedWallet, setConnectedWallet] = useState<string | null>(null);
  const [walletNotice, setWalletNotice] = useState<string | null>(null);

  const priceMin = useMemo(() => {
    const center = spotPrice * (1 + rangeSkewPct / 100);
    return Math.max(spotPrice * 0.05, center * (1 - rangeHalfWidthPct / 100));
  }, [spotPrice, rangeHalfWidthPct, rangeSkewPct]);

  const priceMax = useMemo(() => {
    const center = spotPrice * (1 + rangeSkewPct / 100);
    return Math.max(priceMin * 1.01, center * (1 + rangeHalfWidthPct / 100));
  }, [spotPrice, rangeHalfWidthPct, rangeSkewPct, priceMin]);

  const simulation: ClmmSimResult = useMemo(() => {
    const grossFeeRate = selectedPool.onchain?.grossFeeRate ?? 0.0004;
    const protocolFeeShare = selectedPool.onchain?.protocolFeeShare ?? 0.13;
    const fundFeeShare = selectedPool.onchain?.fundFeeShare ?? 0;
    return simulateClmmPosition({
      depositUsd,
      priceMin,
      priceMax,
      grossFeeRate,
      protocolFeeShare,
      fundFeeShare,
      poolReserveUsd: selectedPool.reserveUsd,
      poolActiveLiquidityFraction: activeLiquidityFrac,
      candles,
    });
  }, [
    selectedPool,
    depositUsd,
    priceMin,
    priceMax,
    activeLiquidityFrac,
    candles,
  ]);

  const loadPool = useCallback(
    async (poolAddr: string, targetDays: 7 | 30) => {
      setLoadingPool(true);
      try {
        const res = await fetch(
          `/api/simulate?pool=${encodeURIComponent(
            poolAddr
          )}&deposit=${depositUsd}&days=${targetDays}&activeFrac=${activeLiquidityFrac}`
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to load pool");
        setMode(data.mode);
        setSelectedPool(data.pool);
        if (data.pool.onchain?.slot) setSolanaSlot(data.pool.onchain.slot);
        // Reconstruct OhlcvCandle[] from simulation series
        const rebuilt: OhlcvCandle[] = data.simulation.series.map(
          (s: {
            timestamp: number;
            price: number;
            high: number;
            low: number;
            volumeUsd: number;
          }) => ({
            timestamp: s.timestamp,
            open: s.price,
            high: s.high,
            low: s.low,
            close: s.price,
            volumeUsd: s.volumeUsd,
          })
        );
        setCandles(rebuilt);
        setVenueComparison(data.venueComparison || []);
        if (data.traces) setTraces(data.traces);
      } catch (e) {
        console.error(e);
      } finally {
        setLoadingPool(false);
      }
    },
    [depositUsd, activeLiquidityFrac]
  );

  async function handleConnectWallet() {
    setWalletNotice(null);
    if (connectedWallet) {
      try {
        await window.solana?.disconnect();
      } catch {
        // ignore
      }
      setConnectedWallet(null);
      return;
    }
    if (typeof window !== "undefined" && window.solana) {
      try {
        const res = await window.solana.connect();
        setConnectedWallet(res.publicKey.toString());
      } catch {
        setWalletNotice("Wallet connection declined.");
      }
    } else {
      setWalletNotice(
        "Phantom extension not detected in this browser — you can still audit any Solana wallet address in the Wallet Slippage tab."
      );
    }
  }

  const onchain = selectedPool.onchain;
  const totalProtocolCutPct =
    ((onchain?.protocolFeeShare ?? 0.13) + (onchain?.fundFeeShare ?? 0)) * 100;

  return (
    <div className="min-h-screen bg-[#07090E] text-slate-100">
      {/* Top Institutional Header */}
      <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#07090E]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <img
              src="/icon.svg"
              alt="RangeLens"
              className="h-8 w-8 rounded-lg border border-cobalt-500/30"
            />
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold tracking-tight text-white">
                  RangeLens
                </span>
                <span className="rounded border border-cobalt-500/30 bg-cobalt-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-cobalt-400">
                  SOLANA CLMM
                </span>
              </div>
              <p className="text-[11px] text-slate-400">
                Concentrated-LP Risk Workbench &amp; Wallet Execution Auditor
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Live Telemetry Pill */}
            <div className="hidden items-center gap-2 rounded-lg border border-white/[0.08] bg-[#0D111B] px-3 py-1.5 font-mono text-[11px] tabular-nums md:flex">
              <span
                className={`h-2 w-2 rounded-full ${
                  mode === "live" ? "bg-ice-400" : "bg-amber-400"
                }`}
              />
              <span className="text-slate-300">
                {mode === "live" ? "CoinGecko Analyst LIVE" : "Snapshot Replay"}
              </span>
              {solanaSlot > 0 && (
                <>
                  <span className="text-slate-600">|</span>
                  <span className="text-slate-400">
                    Solana #{solanaSlot.toLocaleString()}
                  </span>
                </>
              )}
            </div>

            {/* Required CoinGecko Attribution Badge */}
            <a
              href="https://www.coingecko.com/en/api"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#0D111B] px-2.5 py-1.5 text-[11px] font-medium text-slate-300 transition hover:border-cobalt-500/40 hover:text-white"
            >
              Data by CoinGecko API
              <ArrowUpRight className="h-3 w-3 text-slate-400" />
            </a>

            {/* Phantom Wallet Connect */}
            <button
              onClick={handleConnectWallet}
              className="inline-flex items-center gap-1.5 rounded-lg bg-cobalt-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-cobalt-500"
            >
              <Wallet className="h-3.5 w-3.5" />
              {connectedWallet
                ? `${connectedWallet.slice(0, 4)}...${connectedWallet.slice(-4)}`
                : "Connect Phantom"}
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="mx-auto flex max-w-[1440px] gap-1 overflow-x-auto border-t border-white/[0.05] px-4 sm:px-6">
          {(
            [
              { id: "simulator", label: "LP Risk Simulator", icon: Sliders },
              {
                id: "compare",
                label: `Cross-DEX Comparator (${venueComparison.length})`,
                icon: Layers,
              },
              { id: "wallet", label: "Wallet Slippage Audit", icon: Activity },
              { id: "blinks", label: "Solana Blinks & API Trace", icon: Link2 },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex shrink-0 items-center gap-2 border-b-2 px-3.5 py-2.5 text-xs font-medium transition ${
                  active
                    ? "border-cobalt-500 text-white"
                    : "border-transparent text-slate-400 hover:text-slate-200"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6">
        {walletNotice && (
          <div className="mb-4 flex items-center justify-between rounded-lg border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200">
            <span>{walletNotice}</span>
            <button
              onClick={() => setWalletNotice(null)}
              className="ml-3 text-amber-300 hover:text-white"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* TAB 1: LP RISK SIMULATOR */}
        {activeTab === "simulator" && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Left Control Rail */}
            <aside className="space-y-4 lg:col-span-4 xl:col-span-3">
              {/* Pool Picker */}
              <div className="rounded-xl border border-white/[0.08] bg-[#0D111B] p-4">
                <div className="mb-2.5 flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Solana CLMM / DLMM Pools
                  </span>
                  <span className="font-mono text-[10px] text-slate-500">
                    Vol-Filtered
                  </span>
                </div>
                <div className="max-h-[230px] space-y-1.5 overflow-y-auto pr-1">
                  {pools.slice(0, 10).map((p) => {
                    const isSel = p.address === selectedPool.address;
                    return (
                      <button
                        key={p.address}
                        onClick={() => loadPool(p.address, days)}
                        className={`flex w-full items-center justify-between rounded-lg border px-2.5 py-2 text-left transition ${
                          isSel
                            ? "border-cobalt-500/60 bg-cobalt-500/15"
                            : "border-white/[0.05] bg-[#080B12] hover:border-white/[0.14]"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-xs font-semibold text-slate-100">
                              {p.name}
                            </span>
                            <span
                              className={`rounded border px-1 py-0.2 text-[9px] font-medium uppercase ${dexBadgeStyle(
                                p.dexVenue
                              )}`}
                            >
                              {p.dexVenue === "raydium-clmm" ? "raydium" : p.dexVenue}
                            </span>
                          </div>
                          <div className="mt-0.5 font-mono text-[10px] tabular-nums text-slate-400">
                            TVL {fmtCompactUsd(p.reserveUsd)} · 24h{" "}
                            {fmtCompactUsd(p.volume24hUsd)}
                          </div>
                        </div>
                        <div className="text-right font-mono text-[11px] tabular-nums">
                          <div className="text-slate-200">
                            {p.onchain
                              ? `${(p.onchain.grossFeeRate * 100).toFixed(2)}%`
                              : "0.04%"}
                          </div>
                          <div className="text-[10px] text-ice-400">
                            {p.volToTvl24h.toFixed(1)}x V/T
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Position Range Controls */}
              <div className="space-y-4 rounded-xl border border-white/[0.08] bg-[#0D111B] p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Position Parameters
                  </span>
                  <div className="flex rounded-md border border-white/[0.08] bg-[#07090E] p-0.5 font-mono text-[10px]">
                    {([7, 30] as const).map((d) => (
                      <button
                        key={d}
                        onClick={() => {
                          setDays(d);
                          loadPool(selectedPool.address, d);
                        }}
                        className={`rounded px-2 py-0.5 transition ${
                          days === d
                            ? "bg-cobalt-600 text-white"
                            : "text-slate-400 hover:text-slate-200"
                        }`}
                      >
                        {d}D
                      </button>
                    ))}
                  </div>
                </div>

                {/* Capital Deposit */}
                <div>
                  <label className="flex items-center justify-between text-xs text-slate-300">
                    <span>Deposit Capital (USD)</span>
                    <span className="font-mono tabular-nums text-white">
                      ${depositUsd.toLocaleString()}
                    </span>
                  </label>
                  <input
                    type="range"
                    min={1000}
                    max={250000}
                    step={1000}
                    value={depositUsd}
                    onChange={(e) => setDepositUsd(Number(e.target.value))}
                    className="mt-2 w-full"
                  />
                </div>

                {/* Range Width */}
                <div>
                  <div className="flex items-center justify-between text-xs text-slate-300">
                    <span>Half-Width (±%)</span>
                    <span className="font-mono tabular-nums text-cobalt-400">
                      ±{rangeHalfWidthPct}% ({simulation.concentrationMultiplier.toFixed(1)}x)
                    </span>
                  </div>
                  <input
                    type="range"
                    min={2}
                    max={40}
                    step={1}
                    value={rangeHalfWidthPct}
                    onChange={(e) => setRangeHalfWidthPct(Number(e.target.value))}
                    className="mt-2 w-full"
                  />
                  <div className="mt-2 grid grid-cols-4 gap-1.5 font-mono text-[10px]">
                    {[
                      { label: "Tight ±3%", val: 3 },
                      { label: "Core ±8%", val: 8 },
                      { label: "Wide ±16%", val: 16 },
                      { label: "Broad ±30%", val: 30 },
                    ].map((preset) => (
                      <button
                        key={preset.val}
                        onClick={() => {
                          setRangeHalfWidthPct(preset.val);
                          setRangeSkewPct(0);
                        }}
                        className={`rounded border py-1 transition ${
                          rangeHalfWidthPct === preset.val && rangeSkewPct === 0
                            ? "border-cobalt-500 bg-cobalt-500/20 text-white"
                            : "border-white/[0.08] bg-[#080B12] text-slate-400 hover:text-slate-200"
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Range Center Skew */}
                <div>
                  <div className="flex items-center justify-between text-xs text-slate-300">
                    <span>Range Skew vs. Spot</span>
                    <span className="font-mono tabular-nums text-slate-200">
                      {rangeSkewPct > 0 ? `+${rangeSkewPct}%` : `${rangeSkewPct}%`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-15}
                    max={15}
                    step={1}
                    value={rangeSkewPct}
                    onChange={(e) => setRangeSkewPct(Number(e.target.value))}
                    className="mt-2 w-full"
                  />
                </div>

                {/* Pool Active Liquidity Assumption */}
                <div>
                  <div className="flex items-center justify-between text-xs text-slate-300">
                    <span>Competing LP Avg Range</span>
                    <span className="font-mono tabular-nums text-slate-200">
                      ±{Math.round((0.04 + activeLiquidityFrac * 0.24) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={15}
                    max={80}
                    step={5}
                    value={Math.round(activeLiquidityFrac * 100)}
                    onChange={(e) =>
                      setActiveLiquidityFrac(Number(e.target.value) / 100)
                    }
                    className="mt-2 w-full"
                  />
                  <p className="mt-1 text-[10px] text-slate-500">
                    Calibrates your active fee share against competing LPs concentrated around spot — eliminating naive full-range APR inflation.
                  </p>
                </div>

                {/* Exact Bounds & Token Split */}
                <div className="grid grid-cols-2 gap-2 rounded-lg border border-white/[0.06] bg-[#080B12] p-2.5 font-mono text-[11px] tabular-nums">
                  <div>
                    <div className="text-[10px] text-slate-500">P_min</div>
                    <div className="text-slate-100">{fmtPrice(priceMin)}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">P_max</div>
                    <div className="text-slate-100">{fmtPrice(priceMax)}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">
                      Init {selectedPool.baseToken.symbol}
                    </div>
                    <div className="text-ice-400">
                      {simulation.initialBaseWeightPct.toFixed(1)}%
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500">
                      Init {selectedPool.quoteToken.symbol}
                    </div>
                    <div className="text-cobalt-400">
                      {simulation.initialQuoteWeightPct.toFixed(1)}%
                    </div>
                  </div>
                </div>
              </div>

              {/* Solana Mainnet Binary Decoded Account State */}
              <div className="rounded-xl border border-ice-500/25 bg-[#0A111D] p-4">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ice-400">
                    <Cpu className="h-3.5 w-3.5" />
                    Solana Binary Account Decoded
                  </span>
                  <span className="rounded bg-ice-500/15 px-1.5 py-0.5 font-mono text-[10px] text-ice-300">
                    {onchain?.feeSource === "solana-mainnet-rpc" ? "ON-CHAIN" : "FALLBACK"}
                  </span>
                </div>
                <div className="mt-3 space-y-1.5 font-mono text-[11px] tabular-nums">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Protocol</span>
                    <span className="text-slate-100">
                      {onchain?.protocolLabel || selectedPool.dexId}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Gross Swap Fee</span>
                    <span className="text-slate-100">
                      {((onchain?.grossFeeRate ?? 0.0004) * 100).toFixed(3)}%
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Protocol + Fund Cut</span>
                    <span className="text-amber-400">
                      -{totalProtocolCutPct.toFixed(1)}% of fee
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">True Net LP Share</span>
                    <span className="text-ice-400">
                      {((onchain?.netLpFeeShare ?? 0.87) * 100).toFixed(1)}%
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">
                      {onchain?.binStep != null ? "DLMM Bin Step" : "CLMM Tick Spacing"}
                    </span>
                    <span className="text-slate-100">
                      {onchain?.binStep ?? onchain?.tickSpacing ?? "—"}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Account Bytes</span>
                    <span className="text-slate-300">
                      {onchain?.accountLength ? `${onchain.accountLength} B` : "—"}
                    </span>
                  </div>
                </div>
                <a
                  href={`https://solscan.io/account/${selectedPool.address}`}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 inline-flex items-center gap-1 text-[11px] text-cobalt-400 hover:text-cobalt-300"
                >
                  Inspect Pool Account on Solscan
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </aside>

            {/* Right Main Analytical Canvas */}
            <section className="space-y-4 lg:col-span-8 xl:col-span-9">
              {/* Pool Banner */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#0D111B] px-4 py-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-lg font-bold tracking-tight text-white">
                      {selectedPool.name}
                    </h1>
                    <span
                      className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${dexBadgeStyle(
                        selectedPool.dexVenue
                      )}`}
                    >
                      {onchain?.protocolLabel || selectedPool.dexId}
                    </span>
                    {loadingPool && (
                      <span className="font-mono text-xs text-cobalt-400">
                        Syncing CoinGecko OHLCV...
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-3 font-mono text-xs tabular-nums text-slate-400">
                    <span>Spot {fmtPrice(spotPrice)}</span>
                    <span>·</span>
                    <span>TVL {fmtCompactUsd(selectedPool.reserveUsd)}</span>
                    <span>·</span>
                    <span>24h Vol {fmtCompactUsd(selectedPool.volume24hUsd)}</span>
                    <span>·</span>
                    <span>
                      24h Traders {selectedPool.txns24h.uniqueTraders.toLocaleString()}
                    </span>
                  </div>
                </div>

                {/* Risk Verdict Pill */}
                <div
                  className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-semibold ${
                    simulation.netVsHodlUsd >= 0
                      ? "border-ice-500/35 bg-ice-500/10 text-ice-300"
                      : "border-rose-500/35 bg-rose-500/10 text-rose-300"
                  }`}
                >
                  {simulation.netVsHodlUsd >= 0 ? (
                    <ShieldCheck className="h-4 w-4" />
                  ) : (
                    <ShieldAlert className="h-4 w-4" />
                  )}
                  {simulation.netVsHodlUsd >= 0
                    ? `Fees Outpaced IL (+$${simulation.netVsHodlUsd.toFixed(0)})`
                    : `IL Exceeded Net Fees (-$${Math.abs(simulation.netVsHodlUsd).toFixed(0)})`}
                </div>
              </div>

              {/* 6 Precision KPI Cards */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
                <div className="rounded-xl border border-white/[0.08] bg-[#0D111B] p-3.5">
                  <div className="text-[11px] text-slate-400">Net LP Fee APR</div>
                  <div className="mt-1 font-mono text-xl font-bold tabular-nums text-ice-400">
                    {simulation.netFeeAprPct.toFixed(1)}%
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] tabular-nums text-slate-500">
                    Gross {simulation.grossFeeAprPct.toFixed(1)}% (−
                    {totalProtocolCutPct.toFixed(0)}% cut)
                  </div>
                </div>

                <div className="rounded-xl border border-white/[0.08] bg-[#0D111B] p-3.5">
                  <div className="text-[11px] text-slate-400">
                    Net Fees ({days}D)
                  </div>
                  <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-100">
                    +${simulation.netFeesUsd.toFixed(2)}
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] tabular-nums text-amber-400">
                    Protocol took ${simulation.protocolCutUsd.toFixed(2)}
                  </div>
                </div>

                <div className="rounded-xl border border-white/[0.08] bg-[#0D111B] p-3.5">
                  <div className="text-[11px] text-slate-400">
                    Impermanent Loss
                  </div>
                  <div className="mt-1 font-mono text-xl font-bold tabular-nums text-rose-400">
                    {simulation.impermanentLossPct.toFixed(2)}%
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] tabular-nums text-slate-500">
                    ${simulation.impermanentLossUsd.toFixed(2)} vs HODL
                  </div>
                </div>

                <div className="rounded-xl border border-white/[0.08] bg-[#0D111B] p-3.5">
                  <div className="text-[11px] text-slate-400">
                    Net PnL vs. HODL
                  </div>
                  <div
                    className={`mt-1 font-mono text-xl font-bold tabular-nums ${
                      simulation.netVsHodlUsd >= 0 ? "text-ice-400" : "text-rose-400"
                    }`}
                  >
                    {simulation.netVsHodlUsd >= 0 ? "+" : ""}
                    ${simulation.netVsHodlUsd.toFixed(2)}
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] tabular-nums text-slate-500">
                    {simulation.netVsHodlPct >= 0 ? "+" : ""}
                    {simulation.netVsHodlPct.toFixed(2)}% edge
                  </div>
                </div>

                <div className="rounded-xl border border-white/[0.08] bg-[#0D111B] p-3.5">
                  <div className="text-[11px] text-slate-400">In-Range Time</div>
                  <div
                    className={`mt-1 font-mono text-xl font-bold tabular-nums ${
                      simulation.inRangeTimePct >= 70
                        ? "text-cobalt-400"
                        : "text-amber-400"
                    }`}
                  >
                    {simulation.inRangeTimePct.toFixed(1)}%
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] tabular-nums text-slate-500">
                    {simulation.inRangeHours.toFixed(0)}h / {candles.length}h active
                  </div>
                </div>

                <div className="rounded-xl border border-white/[0.08] bg-[#0D111B] p-3.5">
                  <div className="text-[11px] text-slate-400">Max Drawdown</div>
                  <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-100">
                    -{simulation.maxDrawdownPct.toFixed(2)}%
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] tabular-nums text-slate-500">
                    Fee/IL:{" "}
                    {simulation.feeToIlRatio != null
                      ? `${simulation.feeToIlRatio.toFixed(2)}x`
                      : "∞"}
                  </div>
                </div>
              </div>

              {/* Hero Chart: Price Path vs Active Range */}
              <PriceRangeChart
                series={simulation.series}
                priceMin={priceMin}
                priceMax={priceMax}
                pairLabel={`${selectedPool.name} (${onchain?.protocolLabel || selectedPool.dexId})`}
              />

              {/* Secondary Dual Charts */}
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                <EquityCurveChart
                  series={simulation.series}
                  depositUsd={depositUsd}
                />
                <PayoffCurveChart payoffCurve={simulation.payoffCurve} />
              </div>
            </section>
          </div>
        )}

        {/* TAB 2: CROSS-DEX VENUE COMPARATOR */}
        {activeTab === "compare" && (
          <div className="space-y-4">
            <div className="rounded-xl border border-white/[0.08] bg-[#0D111B] p-4">
              <h2 className="text-base font-semibold text-slate-100">
                Cross-DEX Venue Comparison: {selectedPool.name}
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Runs the identical ${depositUsd.toLocaleString()} capital and [{fmtPrice(priceMin)} – {fmtPrice(priceMax)}] range across matching Solana venues using live CoinGecko pool OHLCV &amp; Solana RPC decoded fee splits.
              </p>
            </div>

            <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#0D111B]">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-white/[0.06] bg-[#090C14] text-[11px] uppercase tracking-wider text-slate-400">
                    <tr>
                      <th className="px-4 py-3">Rank &amp; Venue</th>
                      <th className="px-4 py-3 text-right">TVL / 24h Vol</th>
                      <th className="px-4 py-3 text-right">On-Chain Fee (Net LP %)</th>
                      <th className="px-4 py-3 text-right">Net Fee APR</th>
                      <th className="px-4 py-3 text-right">Protocol Cut ($)</th>
                      <th className="px-4 py-3 text-right">Impermanent Loss</th>
                      <th className="px-4 py-3 text-right">Net vs. HODL</th>
                      <th className="px-4 py-3 text-right">In-Range %</th>
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05] font-mono tabular-nums">
                    {venueComparison.map((row, idx) => {
                      const oc = row.pool.onchain;
                      const cutPct =
                        ((oc?.protocolFeeShare ?? 0.13) + (oc?.fundFeeShare ?? 0)) *
                        100;
                      return (
                        <tr key={row.pool.address} className="hover:bg-white/[0.02]">
                          <td className="px-4 py-3 font-sans">
                            <div className="flex items-center gap-2">
                              <span
                                className={`inline-flex h-5 w-5 items-center justify-center rounded-full font-mono text-[10px] font-bold ${
                                  idx === 0
                                    ? "bg-ice-500/20 text-ice-400"
                                    : "bg-white/[0.07] text-slate-400"
                                }`}
                              >
                                {idx + 1}
                              </span>
                              <div>
                                <div className="font-semibold text-slate-100">
                                  {oc?.protocolLabel || row.pool.dexId}
                                </div>
                                <div className="font-mono text-[10px] text-slate-500">
                                  {row.pool.address.slice(0, 8)}...
                                  {row.pool.address.slice(-4)}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="text-slate-100">
                              {fmtCompactUsd(row.pool.reserveUsd)}
                            </div>
                            <div className="text-[10px] text-slate-400">
                              Vol {fmtCompactUsd(row.pool.volume24hUsd)} (
                              {row.pool.volToTvl24h.toFixed(1)}x)
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="text-slate-100">
                              {((oc?.grossFeeRate ?? 0.0004) * 100).toFixed(2)}%
                            </div>
                            <div className="text-[10px] text-amber-400">
                              LP keeps {(100 - cutPct).toFixed(0)}%
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right font-semibold text-ice-400">
                            {row.simulation.netFeeAprPct.toFixed(1)}%
                          </td>
                          <td className="px-4 py-3 text-right text-amber-400">
                            -${row.simulation.protocolCutUsd.toFixed(2)}
                          </td>
                          <td className="px-4 py-3 text-right text-rose-400">
                            {row.simulation.impermanentLossPct.toFixed(2)}%
                          </td>
                          <td
                            className={`px-4 py-3 text-right font-semibold ${
                              row.simulation.netVsHodlUsd >= 0
                                ? "text-ice-400"
                                : "text-rose-400"
                            }`}
                          >
                            {row.simulation.netVsHodlUsd >= 0 ? "+" : ""}$
                            {row.simulation.netVsHodlUsd.toFixed(2)}
                          </td>
                          <td className="px-4 py-3 text-right text-cobalt-400">
                            {row.simulation.inRangeTimePct.toFixed(1)}%
                          </td>
                          <td className="px-4 py-3 text-right font-sans">
                            <button
                              onClick={() => {
                                loadPool(row.pool.address, days);
                                setActiveTab("simulator");
                              }}
                              className="rounded border border-cobalt-500/40 bg-cobalt-500/15 px-2.5 py-1 text-[11px] font-medium text-cobalt-300 hover:bg-cobalt-500/25"
                            >
                              Simulate
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: WALLET EXECUTION-QUALITY & SLIPPAGE AUDITOR */}
        {activeTab === "wallet" && (
          <WalletAuditTab
            connectedWallet={connectedWallet}
            onTracesUpdate={(t) => setTraces(t)}
          />
        )}

        {/* TAB 4: SOLANA BLINKS & LIVE API TRACE */}
        {activeTab === "blinks" && (
          <BlinksAndTraceTab
            pool={selectedPool}
            simulation={simulation}
            connectedWallet={connectedWallet}
            traces={traces}
          />
        )}
      </main>

      {/* Clean Institutional Footer with Required Attribution */}
      <footer className="mt-8 border-t border-white/[0.06] bg-[#06080D] py-5">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 text-xs text-slate-500 sm:px-6">
          <div>
            RangeLens · Built for Long Tail: A CoinGecko API Hackathon on Solana (Trading &amp; Financial Markets Track)
          </div>
          <div className="flex items-center gap-4">
            <span>
              Market &amp; on-chain pool data powered by{" "}
              <a
                href="https://www.coingecko.com/en/api"
                target="_blank"
                rel="noreferrer"
                className="text-slate-300 underline decoration-slate-600 underline-offset-2 hover:text-white"
              >
                CoinGecko API
              </a>
            </span>
            <span>·</span>
            <span>On-chain fees decoded live via Solana Mainnet RPC</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
