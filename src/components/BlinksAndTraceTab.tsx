"use client";

import React, { useEffect, useState } from "react";
import {
  Check,
  Copy,
  FileCode2,
  Link2,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import type { ApiTraceEntry, ClmmSimResult, PoolRecord } from "@/lib/types";

interface Props {
  pool: PoolRecord;
  simulation: ClmmSimResult;
  connectedWallet: string | null;
  traces: ApiTraceEntry[];
}

export function BlinksAndTraceTab({
  pool,
  simulation,
  connectedWallet,
  traces,
}: Props) {
  const [blinkMeta, setBlinkMeta] = useState<Record<string, unknown> | null>(null);
  const [txPreview, setTxPreview] = useState<{
    transaction: string;
    memoText: string;
    auditHash: string;
    message: string;
  } | null>(null);
  const [buildingTx, setBuildingTx] = useState(false);
  const [txError, setTxError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const actionPath = `/api/actions/audit?pool=${encodeURIComponent(
    pool.address
  )}&deposit=${Math.round(simulation.depositUsd)}&min=${simulation.priceMin.toFixed(
    2
  )}&max=${simulation.priceMax.toFixed(2)}`;

  useEffect(() => {
    fetch(actionPath)
      .then((r) => r.json())
      .then((d) => setBlinkMeta(d))
      .catch(() => setBlinkMeta(null));
  }, [actionPath]);

  const origin =
    typeof window !== "undefined" ? window.location.origin : "https://rangelens.vercel.app";
  const dialBlinkUrl = `https://dial.to/?action=solana-action:${encodeURIComponent(
    `${origin}${actionPath}`
  )}`;

  async function buildMemoTransaction() {
    setBuildingTx(true);
    setTxError(null);
    try {
      // Use connected Phantom pubkey, or default to Solana Memo/System demo pubkey for read-only serialization preview
      const signer =
        connectedWallet || "11111111111111111111111111111111";
      const res = await fetch(actionPath, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account: signer }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Transaction build failed");
      setTxPreview(data);
    } catch (e) {
      setTxError(e instanceof Error ? e.message : "Failed to build SPL Memo tx");
    } finally {
      setBuildingTx(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      {/* Left: Solana Actions / Blink Risk Card */}
      <div className="space-y-4 rounded-xl border border-white/[0.08] bg-[#0D111B] p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-cobalt-500/30 bg-cobalt-500/10 px-2.5 py-0.5 text-[11px] font-medium text-cobalt-400">
              <Link2 className="h-3 w-3" /> Solana Actions Spec v2.2.1 (Blinks)
            </span>
            <h3 className="mt-2 text-base font-semibold text-slate-100">
              Shareable On-Chain LP Risk Attestation Blink
            </h3>
            <p className="mt-1 text-xs text-slate-400">
              Exposes <code className="text-slate-300">/actions.json</code> and{" "}
              <code className="text-slate-300">/api/actions/audit</code> so any Blink wallet or client renders live CoinGecko + Solana RPC metrics and serializes a 0-SOL SPL Memo attestation transaction.
            </p>
          </div>
        </div>

        {/* Simulated Blink Card Preview */}
        <div className="rounded-xl border border-cobalt-500/25 bg-[#080B12] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-100">
              {(blinkMeta?.title as string) || `RangeLens Risk Audit: ${pool.name}`}
            </span>
            <span className="rounded bg-ice-500/15 px-2 py-0.5 font-mono text-[10px] text-ice-400">
              LIVE BLINK
            </span>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-300">
            {(blinkMeta?.description as string) ||
              "Loading live Solana Actions v2.2 metadata..."}
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button
              onClick={buildMemoTransaction}
              disabled={buildingTx}
              className="inline-flex items-center gap-1.5 rounded-lg bg-cobalt-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-cobalt-500 disabled:opacity-50"
            >
              <ShieldCheck className="h-4 w-4" />
              {buildingTx
                ? "Serializing SPL Memo Tx..."
                : connectedWallet
                ? "Build SPL Memo Tx for Phantom"
                : "Build & Inspect 0-SOL SPL Memo Tx"}
            </button>

            <button
              onClick={() => {
                navigator.clipboard?.writeText(dialBlinkUrl);
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-white/[0.08]"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-ice-400" /> Copied Blink URL
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" /> Copy dial.to Blink Link
                </>
              )}
            </button>
          </div>

          {txError && (
            <div className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-300">
              {txError}
            </div>
          )}

          {txPreview && (
            <div className="mt-3 space-y-2 rounded-lg border border-ice-500/25 bg-ice-500/[0.06] p-3 font-mono text-[11px]">
              <div className="flex items-center justify-between text-ice-400">
                <span>SPL Memo Transaction Serialized (Live Mainnet Blockhash)</span>
                <span>SHA256: {txPreview.auditHash}</span>
              </div>
              <div className="break-all text-slate-200">
                <span className="text-slate-500">Memo: </span>
                {txPreview.memoText}
              </div>
              <div className="break-all text-[10px] text-slate-400">
                <span className="text-slate-500">Base64 Tx: </span>
                {txPreview.transaction.slice(0, 128)}...
              </div>
            </div>
          )}
        </div>

        <div className="rounded-lg border border-white/[0.06] bg-[#080B12] p-3">
          <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-medium text-slate-400">
            <FileCode2 className="h-3.5 w-3.5" /> Raw Action Endpoint
          </div>
          <code className="block break-all font-mono text-[11px] text-cobalt-400">
            GET / POST {actionPath}
          </code>
        </div>
      </div>

      {/* Right: Live CoinGecko API & Solana RPC Trace */}
      <div className="rounded-xl border border-white/[0.08] bg-[#0D111B] p-5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="flex items-center gap-2 text-base font-semibold text-slate-100">
              <Terminal className="h-4 w-4 text-ice-400" />
              Live CoinGecko Analyst &amp; Solana RPC Trace
            </h3>
            <p className="mt-0.5 text-xs text-slate-400">
              Transparent server-side telemetry — keys stay strictly in server env vars, never exposed to browser JS.
            </p>
          </div>
        </div>

        <div className="mt-4 max-h-[380px] space-y-2 overflow-y-auto pr-1">
          {traces.map((t, i) => (
            <div
              key={`${t.timestamp}-${i}`}
              className="rounded-lg border border-white/[0.06] bg-[#080B12] px-3 py-2 font-mono text-[11px]"
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                    t.source === "coingecko-analyst"
                      ? "bg-cobalt-500/15 text-cobalt-400"
                      : t.source === "solana-mainnet-rpc"
                      ? "bg-ice-500/15 text-ice-400"
                      : "bg-amber-500/15 text-amber-400"
                  }`}
                >
                  {t.source}
                </span>
                <span className="tabular-nums text-slate-400">
                  HTTP {t.status} · {t.latencyMs}ms {t.cached ? "(cache)" : "(live)"}
                </span>
              </div>
              <div className="mt-1 break-all text-slate-300">{t.endpoint}</div>
            </div>
          ))}
          {traces.length === 0 && (
            <div className="rounded-lg border border-white/[0.06] bg-[#080B12] p-4 text-xs text-slate-400">
              Switch pools or run a wallet audit to observe live server-side CoinGecko &amp; Solana RPC calls.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
