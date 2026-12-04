"use client";

import React, { useMemo, useState } from "react";
import type { ClmmSimPoint } from "@/lib/types";

interface Props {
  series: ClmmSimPoint[];
  depositUsd: number;
}

export function EquityCurveChart({ series, depositUsd }: Props) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const W = 540;
  const H = 240;
  const pad = { top: 18, right: 62, bottom: 28, left: 12 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const { minY, maxY, pts } = useMemo(() => {
    if (!series.length) return { minY: 0, maxY: 1, pts: [] };
    const vals = series.flatMap((s) => [s.totalLpValueUsd, s.hodlValueUsd, depositUsd]);
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    const margin = Math.max((hi - lo) * 0.14, depositUsd * 0.008);
    const yLo = lo - margin;
    const yHi = hi + margin;
    const toX = (i: number) =>
      pad.left + (series.length > 1 ? (i / (series.length - 1)) * plotW : plotW / 2);
    const toY = (v: number) => pad.top + ((yHi - v) / (yHi - yLo)) * plotH;

    return {
      minY: yLo,
      maxY: yHi,
      pts: series.map((s, i) => ({
        ...s,
        x: toX(i),
        yLp: toY(s.totalLpValueUsd),
        yHodl: toY(s.hodlValueUsd),
      })),
    };
  }, [series, depositUsd, plotW, plotH, pad.left, pad.top]);

  const lpPath = pts
    .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.yLp.toFixed(1)}`)
    .join(" ");
  const hodlPath = pts
    .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.yHodl.toFixed(1)}`)
    .join(" ");

  const active = hoverIdx !== null ? pts[hoverIdx] : pts[pts.length - 1];
  const yTicks = [0, 0.5, 1].map((t) => maxY - t * (maxY - minY));

  return (
    <div className="rounded-xl border border-white/[0.08] bg-[#0D111B] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-100">
            LP Total Value (Incl. Net Fees) vs. HODL
          </h3>
          <p className="text-xs text-slate-400">
            Accounts for on-chain protocol fee deduction &amp; mark-to-market IL
          </p>
        </div>
        {active && (
          <div className="flex items-center gap-3 font-mono text-xs tabular-nums">
            <span className="text-ice-400">
              LP ${active.totalLpValueUsd.toLocaleString(undefined, { maximumFractionDigits: 0 })}
            </span>
            <span className="text-slate-400">
              HODL ${active.hodlValueUsd.toLocaleString(undefined, { maximumFractionDigits: 0 })}
            </span>
          </div>
        )}
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-[215px] w-full select-none"
        onMouseLeave={() => setHoverIdx(null)}
        onMouseMove={(e) => {
          if (!pts.length) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / rect.width) * W;
          const clamped = Math.max(pad.left, Math.min(pad.left + plotW, relX));
          const idx = Math.round(((clamped - pad.left) / plotW) * (pts.length - 1));
          setHoverIdx(Math.max(0, Math.min(pts.length - 1, idx)));
        }}
      >
        {yTicks.map((v, i) => {
          const y = pad.top + (i / (yTicks.length - 1)) * plotH;
          return (
            <g key={i}>
              <line
                x1={pad.left}
                x2={pad.left + plotW}
                y1={y}
                y2={y}
                stroke="rgba(148,163,184,0.1)"
              />
              <text
                x={pad.left + plotW + 6}
                y={y + 4}
                fill="#94A3B8"
                fontSize="10"
                fontFamily="var(--font-jetbrains), monospace"
              >
                ${v.toLocaleString(undefined, { maximumFractionDigits: 0 })}
              </text>
            </g>
          );
        })}

        <path
          d={hodlPath}
          fill="none"
          stroke="#94A3B8"
          strokeDasharray="4 4"
          strokeWidth="1.6"
        />
        <path d={lpPath} fill="none" stroke="#22D3EE" strokeWidth="2.2" />

        {active && (
          <g>
            <line
              x1={active.x}
              x2={active.x}
              y1={pad.top}
              y2={pad.top + plotH}
              stroke="rgba(148,163,184,0.3)"
              strokeDasharray="2 2"
            />
            <circle cx={active.x} cy={active.yLp} r="3.8" fill="#22D3EE" stroke="#07090E" strokeWidth="1.8" />
            <circle cx={active.x} cy={active.yHodl} r="3.2" fill="#94A3B8" stroke="#07090E" strokeWidth="1.5" />
          </g>
        )}
      </svg>

      <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
        <div className="flex items-center gap-4">
          <span className="flex items-center gap-1.5">
            <span className="h-0.5 w-3 bg-ice-400" /> LP + Net Fees
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-0.5 w-3 border-t border-dashed border-slate-400" /> HODL Initial Split
          </span>
        </div>
        {active && (
          <span className="font-mono tabular-nums text-slate-400">
            Net Fees: +${active.cumulativeNetFeesUsd.toFixed(2)}
          </span>
        )}
      </div>
    </div>
  );
}
