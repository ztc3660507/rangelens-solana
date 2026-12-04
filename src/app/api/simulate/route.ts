import { NextRequest, NextResponse } from "next/server";
import { simulateClmmPosition } from "@/lib/clmm-math";
import {
  fetchPoolDetailAndOhlcv,
  fetchTopSolanaClmmPools,
  getRecentTraces,
} from "@/lib/coingecko";
import type { VenueComparisonRow } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const poolAddress =
      sp.get("pool")?.trim() || "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE";
    const depositUsd = Math.max(100, Number(sp.get("deposit") || 10000));
    const days: 7 | 30 = sp.get("days") === "30" ? 30 : 7;
    const activeFrac = Math.min(
      1,
      Math.max(0.15, Number(sp.get("activeFrac") || 0.35))
    );
    const includePeers = sp.get("compare") !== "0";

    const { mode, pool, candles } = await fetchPoolDetailAndOhlcv(
      poolAddress,
      days
    );
    if (!candles.length) {
      return NextResponse.json(
        { error: "No historical OHLCV candles available for this pool" },
        { status: 404 }
      );
    }

    const spot = candles[candles.length - 1].close;
    const rawMin = Number(sp.get("min"));
    const rawMax = Number(sp.get("max"));
    const priceMin =
      Number.isFinite(rawMin) && rawMin > 0 ? rawMin : Number((spot * 0.92).toFixed(4));
    const priceMax =
      Number.isFinite(rawMax) && rawMax > priceMin
        ? rawMax
        : Number((spot * 1.08).toFixed(4));

    const grossFeeRate = pool.onchain?.grossFeeRate ?? 0.0004;
    const protocolFeeShare = pool.onchain?.protocolFeeShare ?? 0.13;
    const fundFeeShare = pool.onchain?.fundFeeShare ?? 0;

    const simulation = simulateClmmPosition({
      depositUsd,
      priceMin,
      priceMax,
      grossFeeRate,
      protocolFeeShare,
      fundFeeShare,
      poolReserveUsd: pool.reserveUsd,
      poolActiveLiquidityFraction: activeFrac,
      candles,
    });

    // Optional Cross-DEX Venue Comparison for matching token pair (e.g., SOL / USDC across Orca, Raydium CLMM, Meteora DLMM)
    const venueComparison: VenueComparisonRow[] = [];
    if (includePeers) {
      const topRes = await fetchTopSolanaClmmPools(16);
      const normPair = (s: string) =>
        s
          .toUpperCase()
          .replace(/\s+/g, "")
          .split("/")
          .sort()
          .join("/");

      const targetPair = normPair(pool.name);
      const peers = topRes.pools
        .filter((p) => normPair(p.name) === targetPair)
        .slice(0, 4);

      // Ensure active pool is included
      if (!peers.some((p) => p.address === pool.address)) {
        peers.unshift(pool);
      }

      const settled = await Promise.allSettled(
        peers.map(async (peer) => {
          const peerData =
            peer.address === pool.address
              ? { pool, candles }
              : await fetchPoolDetailAndOhlcv(peer.address, days);

          if (!peerData.candles.length) return null;
          const sim = simulateClmmPosition({
            depositUsd,
            priceMin,
            priceMax,
            grossFeeRate: peerData.pool.onchain?.grossFeeRate ?? 0.0004,
            protocolFeeShare: peerData.pool.onchain?.protocolFeeShare ?? 0.13,
            fundFeeShare: peerData.pool.onchain?.fundFeeShare ?? 0,
            poolReserveUsd: peerData.pool.reserveUsd,
            poolActiveLiquidityFraction: activeFrac,
            candles: peerData.candles,
          });
          // Risk-adjusted score: Net vs HODL % + weighted Net Fee APR - Max Drawdown penalty
          const netScore =
            sim.netVsHodlPct * 10 + sim.netFeeAprPct * 0.15 - sim.maxDrawdownPct * 1.2;
          return { pool: peerData.pool, simulation: sim, netScore };
        })
      );

      for (const r of settled) {
        if (r.status === "fulfilled" && r.value) {
          venueComparison.push(r.value);
        }
      }
      venueComparison.sort((a, b) => b.netScore - a.netScore);
    }

    return NextResponse.json({
      mode,
      pool,
      simulation,
      venueComparison,
      traces: getRecentTraces(),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Simulation failed" },
      { status: 500 }
    );
  }
}
