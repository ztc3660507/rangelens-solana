import React from "react";
import { simulateClmmPosition } from "@/lib/clmm-math";
import {
  fetchPoolDetailAndOhlcv,
  fetchTopSolanaClmmPools,
  getRecentTraces,
} from "@/lib/coingecko";
import type { VenueComparisonRow } from "@/lib/types";
import { RangeLensApp } from "@/components/RangeLensApp";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const { mode, solanaSlot, pools } = await fetchTopSolanaClmmPools(16);
  const primaryPool =
    pools.find((p) => p.name.includes("SOL") && p.name.includes("USDC")) ??
    pools[0];

  const { pool, candles } = await fetchPoolDetailAndOhlcv(primaryPool.address, 7);
  const spot = candles[candles.length - 1]?.close || pool.basePriceUsd || 66.5;
  const priceMin = spot * 0.92;
  const priceMax = spot * 1.08;

  // Build initial cross-DEX venue comparison for matching pair (e.g., Orca vs Raydium CLMM vs Meteora DLMM)
  const normPair = (s: string) =>
    s
      .toUpperCase()
      .replace(/\s+/g, "")
      .split("/")
      .sort()
      .join("/");
  const targetPair = normPair(pool.name);
  const peers = pools.filter((p) => normPair(p.name) === targetPair).slice(0, 4);

  const venueComparison: VenueComparisonRow[] = [];
  const settled = await Promise.allSettled(
    peers.map(async (peer) => {
      const peerData =
        peer.address === pool.address
          ? { pool, candles }
          : await fetchPoolDetailAndOhlcv(peer.address, 7);
      if (!peerData.candles.length) return null;
      const sim = simulateClmmPosition({
        depositUsd: 10_000,
        priceMin,
        priceMax,
        grossFeeRate: peerData.pool.onchain?.grossFeeRate ?? 0.0004,
        protocolFeeShare: peerData.pool.onchain?.protocolFeeShare ?? 0.13,
        fundFeeShare: peerData.pool.onchain?.fundFeeShare ?? 0,
        poolReserveUsd: peerData.pool.reserveUsd,
        poolActiveLiquidityFraction: 0.35,
        candles: peerData.candles,
      });
      const netScore =
        sim.netVsHodlPct * 10 + sim.netFeeAprPct * 0.15 - sim.maxDrawdownPct * 1.2;
      return { pool: peerData.pool, simulation: sim, netScore };
    })
  );

  for (const r of settled) {
    if (r.status === "fulfilled" && r.value) venueComparison.push(r.value);
  }
  venueComparison.sort((a, b) => b.netScore - a.netScore);

  return (
    <RangeLensApp
      initialMode={mode}
      initialSolanaSlot={solanaSlot}
      initialPools={pools}
      initialPool={pool}
      initialCandles={candles}
      initialVenueComparison={venueComparison}
      initialTraces={getRecentTraces()}
    />
  );
}
