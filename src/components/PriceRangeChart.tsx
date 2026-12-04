"use client";

import React, { useMemo, useState } from "react";
import type { ClmmSimPoint } from "@/lib/types";

interface Props {
  series: ClmmSimPoint[];
  priceMin: number;
  priceMax: number;
  pairLabel: string;
}

function fmtPrice(v: number): string {
  if (v >= 1000) return `$${v.toLocaleString(undefined, { maximumFractionDigits: 0 })}`;
  if (v >= 1) return `$${v.toFixed(2)}`;
  return `$${v.toFixed(4)}`;
}

function fmtTime(ts: number): string {
  const d = new Date(ts * 1000);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, "0")}:00`;
}

export function PriceRangeChart({ series, priceMin, priceMax, pairLabel }: Props) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const W = 760;
  const H = 290;
  const pad = { top: 20, right: 64, bottom: 32, left: 16 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const { minY, maxY, maxVol, points, bandTop, bandBottom } = useMemo(() => {
    if (!series.length) {
      return { minY: 0, maxY: 1, maxVol: 1, points: [], bandTop: 0, bandBottom: 0 };
    }
    const lows = series.map((s) => s.low);
    const highs = series.map((s) => s.high);
    const rawMin = Math.min(...lows, priceMin);
    const rawMax = Math.max(...highs, priceMax);
    const margin = Math.max((rawMax - rawMin) * 0.1, rawMax * 0.01);
    const lo = Math.max(0, rawMin - margin);
    const hi = rawMax + margin;
    const mv = Math.max(...series.map((s) => s.volumeUsd), 1);

    const toX = (i: number) =>
      pad.left + (series.length > 1 ? (i / (series.length - 1)) * plotW : plotW / 2);
    const toY = (v: number) => pad.top + ((hi - v) / (hi - lo)) * plotH;

    return {
      minY: lo,
      maxY: hi,
      maxVol: mv,
      points: series.map((s, i) => ({
        ...s,
        x: toX(i),
        y: toY(s.price),
        yHigh: toY(s.high),
        yLow: toY(s.low),
        volH: (s.volumeUsd / mv) * (plotH * 0.22),
      })),
      bandTop: Math.max(pad.top, Math.min(pad.top + plotH, toY(priceMax))),
      bandBottom: Math.max(pad.top, Math.min(pad.top + plotH, toY(priceMin))),
    };
  }, [series, priceMin, priceMax, plotW, plotH, pad.left, pad.top]);

  const pathD = useMemo(() => {
    if (!points.length) return "";
    return points
      .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(" ");
  }, [points]);

  const activePoint = hoverIdx !== null ? points[hoverIdx] : points[points.length - 1];
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => maxY - t * (maxY - minY));

  return (
    <div className="rounded-xl border border-white/[0.08] bg-[#0D111B] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-slate-100">
            Historical Price Path vs. Active Liquidity Band
          </h3>
          <p className="text-xs text-slate-400">
            {pairLabel} hourly OHLCV · Shaded cobalt band marks active fee-earning range
          </p>
        </div>
        {activePoint && (
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-white/[0.06] bg-[#080B12] px-3 py-1.5 font-mono text-xs tabular-nums">
            <span className="text-slate-400">{fmtTime(activePoint.timestamp)} UTC</span>
            <span className="text-slate-100">{fmtPrice(activePoint.price)}</span>
            <span
              className={
                activePoint.inRangeFraction > 0 ? "text-ice-400" : "text-amber-400"
              }
            >
              {activePoint.inRangeFraction >= 0.99
                ? "IN RANGE"
                : activePoint.inRangeFraction > 0
                ? `${(activePoint.inRangeFraction * 100).toFixed(0)}% IN RANGE`
                : "OUT OF RANGE"}
            </span>
          </div>
        )}
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-[260px] w-full select-none"
        onMouseLeave={() => setHoverIdx(null)}
        onMouseMove={(e) => {
          if (!points.length) return;
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = ((e.clientX - rect.left) / rect.width) * W;
          const clamped = Math.max(pad.left, Math.min(pad.left + plotW, relX));
          const idx = Math.round(((clamped - pad.left) / plotW) * (points.length - 1));
          setHoverIdx(Math.max(0, Math.min(points.length - 1, idx)));
        }}
      >
        <defs>
          <linearGradient id="rlBandGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#22D3EE" stopOpacity="0.08" />
          </linearGradient>
        </defs>

        {/* Horizontal gridlines + Y labels */}
        {yTicks.map((val, i) => {
          const y = pad.top + (i / (yTicks.length - 1)) * plotH;
          return (
            <g key={i}>
              <line
                x1={pad.left}
                x2={pad.left + plotW}
                y1={y}
                y2={y}
                stroke="rgba(148,163,184,0.10)"
                strokeWidth="1"
              />
              <text
                x={pad.left + plotW + 6}
                y={y + 4}
                fill="#94A3B8"
                fontSize="10"
                fontFamily="var(--font-jetbrains), monospace"
              >
                {fmtPrice(val)}
              </text>
            </g>
          );
        })}

        {/* Active LP range band */}
        <rect
          x={pad.left}
          y={bandTop}
          width={plotW}
          height={Math.max(2, bandBottom - bandTop)}
          fill="url(#rlBandGrad)"
        />
        <line
          x1={pad.left}
          x2={pad.left + plotW}
          y1={bandTop}
          y2={bandTop}
          stroke="#60A5FA"
          strokeDasharray="4 4"
          strokeWidth="1.2"
        />
        <line
          x1={pad.left}
          x2={pad.left + plotW}
          y1={bandBottom}
          y2={bandBottom}
          stroke="#60A5FA"
          strokeDasharray="4 4"
          strokeWidth="1.2"
        />

        {/* Volume histogram */}
        {points.map((p, i) => (
          <rect
            key={i}
            x={p.x - Math.max(1, plotW / points.length / 2.6)}
            y={pad.top + plotH - p.volH}
            width={Math.max(1.5, plotW / points.length - 1)}
            height={p.volH}
            fill={p.inRangeFraction > 0 ? "rgba(34,211,238,0.22)" : "rgba(245,158,11,0.16)"}
          />
        ))}

        {/* Price trajectory */}
        <path d={pathD} fill="none" stroke="#E2E8F0" strokeWidth="2" strokeLinejoin="round" />

        {/* Out-of-range markers */}
        {points.map((p, i) =>
          p.inRangeFraction === 0 && i % Math.max(1, Math.floor(points.length / 40)) === 0 ? (
            <circle key={`oor-${i}`} cx={p.x} cy={p.y} r="2.2" fill="#F59E0B" />
          ) : null
        )}

        {/* Hover crosshair */}
        {activePoint && (
          <g>
            <line
              x1={activePoint.x}
              x2={activePoint.x}
              y1={pad.top}
              y2={pad.top + plotH}
              stroke="rgba(148,163,184,0.35)"
              strokeDasharray="2 2"
            />
            <circle
              cx={activePoint.x}
              cy={activePoint.y}
              r="4"
              fill={activePoint.inRangeFraction > 0 ? "#22D3EE" : "#F59E0B"}
              stroke="#07090E"
              strokeWidth="2"
            />
          </g>
        )}

        {/* Range edge tags with clean dark backing pill */}
        <g>
          <rect
            x={pad.left + 4}
            y={Math.max(pad.top + 1, bandTop - 15)}
            width="92"
            height="14"
            rx="3"
            fill="#07090E"
            fillOpacity="0.88"
          />
          <text
            x={pad.left + 8}
            y={Math.max(pad.top + 11, bandTop - 5)}
            fill="#60A5FA"
            fontSize="10"
            fontFamily="var(--font-jetbrains), monospace"
          >
            P_max {fmtPrice(priceMax)}
          </text>
          <rect
            x={pad.left + 4}
            y={Math.min(pad.top + plotH - 14, bandBottom + 2)}
            width="92"
            height="14"
            rx="3"
            fill="#07090E"
            fillOpacity="0.88"
          />
          <text
            x={pad.left + 8}
            y={Math.min(pad.top + plotH - 4, bandBottom + 12)}
            fill="#60A5FA"
            fontSize="10"
            fontFamily="var(--font-jetbrains), monospace"
          >
            P_min {fmtPrice(priceMin)}
          </text>
        </g>

        {/* Bottom time axis */}
        {[0, 0.33, 0.66, 1].map((t, i) => {
          const idx = Math.min(points.length - 1, Math.round(t * (points.length - 1)));
          const pt = points[idx];
          if (!pt) return null;
          return (
            <text
              key={i}
              x={pt.x}
              y={H - 8}
              textAnchor={i === 0 ? "start" : i === 3 ? "end" : "middle"}
              fill="#64748B"
              fontSize="10"
              fontFamily="var(--font-jetbrains), monospace"
            >
              {fmtTime(pt.timestamp)}
            </text>
          );
        })}
      </svg>

      <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
        <div className="flex items-center gap-4">
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-slate-200" /> Pool Price
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-sm bg-cobalt-500/50" /> Active Band
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-amber-400" /> Out-of-Range
          </span>
          <span className="hidden sm:inline">
            Peak Hourly Vol: ${(maxVol / 1e6).toFixed(2)}M
          </span>
        </div>
        <span>Data by CoinGecko API</span>
      </div>
    </div>
  );
}
