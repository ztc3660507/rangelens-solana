"use client";

import React, { useMemo, useState } from "react";
import type { PayoffShockPoint } from "@/lib/types";

interface Props {
  payoffCurve: PayoffShockPoint[];
}

export function PayoffCurveChart({ payoffCurve }: Props) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const W = 540;
  const H = 240;
  const pad = { top: 18, right: 56, bottom: 28, left: 12 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const { minIl, pts } = useMemo(() => {
    if (!payoffCurve.length) return { minIl: -10, pts: [] };
    const worst = Math.min(...payoffCurve.map((p) => p.ilPct), -2);
    const yLo = Math.floor(worst * 1.15);
    const yHi = 0.5;
    const toX = (i: number) =>
      pad.left + (payoffCurve.length > 1 ? (i / (payoffCurve.length - 1)) * plotW : plotW / 2);
    const toY = (v: number) => pad.top + ((yHi - v) / (yHi - yLo)) * plotH;

    return {
      minIl: yLo,
      pts: payoffCurve.map((p, i) => ({
        ...p,
        x: toX(i),
        y: toY(p.ilPct),
        yZero: toY(0),
      })),
    };
  }, [payoffCurve, plotW, plotH, pad.left, pad.top]);

  const pathD = pts
    .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(" ");

  const areaD = pts.length
    ? `${pathD} L${pts[pts.length - 1].x.toFixed(1)},${pts[0].yZero.toFixed(1)} L${pts[0].x.toFixed(1)},${pts[0].yZero.toFixed(1)} Z`
    : "";

  const active =
    hoverIdx !== null ? pts[hoverIdx] : pts[Math.floor(pts.length / 2)] ?? pts[0];

  const yTicks = [0, minIl / 2, minIl];

  return (
    <div className="rounded-xl border border-white/[0.08] bg-[#0D111B] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-100">
            Impermanent Loss Stress Curve (±40% Shock)
          </h3>
          <p className="text-xs text-slate-400">
            Exact concentrated convexity risk before fees across spot moves
          </p>
        </div>
        {active && (
          <div className="flex items-center gap-3 font-mono text-xs tabular-nums">
            <span className="text-slate-300">
              {active.shockPct >= 0 ? `+${active.shockPct}%` : `${active.shockPct}%`}
            </span>
            <span className="text-rose-400">
              IL {active.ilPct.toFixed(2)}% (${active.ilUsd.toFixed(0)})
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
        <defs>
          <linearGradient id="rlIlGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#F43F5E" stopOpacity="0.06" />
            <stop offset="100%" stopColor="#F43F5E" stopOpacity="0.32" />
          </linearGradient>
        </defs>

        {yTicks.map((v, i) => {
          const y = pad.top + ((0.5 - v) / (0.5 - minIl)) * plotH;
          return (
            <g key={i}>
              <line
                x1={pad.left}
                x2={pad.left + plotW}
                y1={y}
                y2={y}
                stroke="rgba(148,163,184,0.12)"
              />
              <text
                x={pad.left + plotW + 6}
                y={y + 4}
                fill="#94A3B8"
                fontSize="10"
                fontFamily="var(--font-jetbrains), monospace"
              >
                {v.toFixed(1)}%
              </text>
            </g>
          );
        })}

        <path d={areaD} fill="url(#rlIlGrad)" />
        <path d={pathD} fill="none" stroke="#F43F5E" strokeWidth="2.1" />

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
            <circle cx={active.x} cy={active.y} r="3.8" fill="#F43F5E" stroke="#07090E" strokeWidth="1.8" />
          </g>
        )}

        {[-40, -20, 0, 20, 40].map((s) => {
          const idx = pts.findIndex((p) => p.shockPct === s);
          if (idx === -1) return null;
          return (
            <text
              key={s}
              x={pts[idx].x}
              y={H - 8}
              textAnchor="middle"
              fill="#64748B"
              fontSize="10"
              fontFamily="var(--font-jetbrains), monospace"
            >
              {s > 0 ? `+${s}%` : `${s}%`}
            </text>
          );
        })}
      </svg>

      <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
        <span>Exact Uniswap-v3 / CLMM closed-form IL invariant (≤ 0%)</span>
        {active && (
          <span className={active.inRange ? "text-ice-400" : "text-amber-400"}>
            {active.inRange ? "In-Range at Shock" : "100% Single-Sided"}
          </span>
        )}
      </div>
    </div>
  );
}
