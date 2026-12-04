import type {
  AuditedTrade,
  OhlcvCandle,
  WalletAuditReport,
  WalletTradeItem,
} from "./types";

/**
 * Matches a swap timestamp to the nearest CoinGecko OHLCV candle (within `maxDeltaSec`)
 * and returns its typical mid-price (H+L+C)/3 for execution-quality benchmarking.
 */
export function findNearestCandleMid(
  unixTime: number,
  candles: OhlcvCandle[],
  maxDeltaSec = 7200
): number | null {
  if (!candles.length) return null;
  let best: OhlcvCandle | null = null;
  let bestDist = Infinity;
  for (const c of candles) {
    const d = Math.abs(c.timestamp - unixTime);
    if (d < bestDist) {
      bestDist = d;
      best = c;
    }
  }
  if (!best || bestDist > maxDeltaSec) return null;
  const typical = (best.high + best.low + best.close) / 3;
  return typical > 0 ? typical : best.close;
}

/**
 * Evaluates a list of real CoinGecko wallet trades against matched pool OHLCV candles
 * to quantify signed execution slippage (bps) and hidden USD execution drag.
 *
 * Sign convention:
 * - Positive slippageBps = adverse execution (trader received worse price than pool mid)
 * - Negative slippageBps = price improvement vs candle mid
 */
export function auditWalletExecution(params: {
  walletAddress: string;
  trades: WalletTradeItem[];
  poolCandlesByAddress: Record<string, OhlcvCandle[]>;
  solBalance: number | null;
  solanaSlot: number | null;
  realizedPnlUsd: number | null;
  unrealizedPnlUsd: number | null;
  totalTokensTraded: number | null;
}): WalletAuditReport {
  const {
    walletAddress,
    trades,
    poolCandlesByAddress,
    solBalance,
    solanaSlot,
    realizedPnlUsd,
    unrealizedPnlUsd,
    totalTokensTraded,
  } = params;

  const audited: AuditedTrade[] = [];
  const venueAgg = new Map<
    string,
    { trades: number; volumeUsd: number; weightedBpsSum: number; matchedVol: number; hiddenCostUsd: number }
  >();

  let totalVolumeUsd = 0;
  let matchedTradesCount = 0;
  let matchedVolumeUsd = 0;
  let weightedBpsNumerator = 0;
  let totalHiddenSlippageUsd = 0;
  let toxicFillsCount = 0;

  for (const t of trades) {
    totalVolumeUsd += t.volumeUsd;
    const candles = poolCandlesByAddress[t.poolAddress] ?? [];
    const executionPriceUsd =
      t.kind === "buy" ? t.priceToUsd : t.priceFromUsd;

    const benchmarkPriceUsd = findNearestCandleMid(t.unixTime, candles);

    let slippageBps: number | null = null;
    let hiddenCostUsd: number | null = null;
    let severity: AuditedTrade["severity"] = "unmatched";

    if (benchmarkPriceUsd && benchmarkPriceUsd > 0 && executionPriceUsd > 0) {
      // Check scale compatibility (candles may be priced in base USD vs quote token; guard >10x scale mismatch)
      const ratio = executionPriceUsd / benchmarkPriceUsd;
      if (ratio >= 0.4 && ratio <= 2.5) {
        // For a BUY: paying higher than mid is adverse (+). For a SELL: receiving lower than mid is adverse (+).
        const rawDiff =
          t.kind === "buy"
            ? (executionPriceUsd - benchmarkPriceUsd) / benchmarkPriceUsd
            : (benchmarkPriceUsd - executionPriceUsd) / benchmarkPriceUsd;
        slippageBps = Math.max(-500, Math.min(1500, rawDiff * 10_000));
        hiddenCostUsd = (slippageBps / 10_000) * t.volumeUsd;

        matchedTradesCount += 1;
        matchedVolumeUsd += t.volumeUsd;
        weightedBpsNumerator += slippageBps * t.volumeUsd;
        totalHiddenSlippageUsd += Math.max(0, hiddenCostUsd);

        if (t.isAnomalous || slippageBps >= 80) {
          severity = "toxic";
          toxicFillsCount += 1;
        } else if (slippageBps >= 30) {
          severity = "elevated";
        } else if (slippageBps <= 5) {
          severity = "optimal";
        } else {
          severity = "normal";
        }
      }
    }

    const dexKey = t.poolDex || "solana-dex";
    const cur = venueAgg.get(dexKey) ?? {
      trades: 0,
      volumeUsd: 0,
      weightedBpsSum: 0,
      matchedVol: 0,
      hiddenCostUsd: 0,
    };
    cur.trades += 1;
    cur.volumeUsd += t.volumeUsd;
    if (slippageBps !== null && hiddenCostUsd !== null) {
      cur.weightedBpsSum += slippageBps * t.volumeUsd;
      cur.matchedVol += t.volumeUsd;
      cur.hiddenCostUsd += Math.max(0, hiddenCostUsd);
    }
    venueAgg.set(dexKey, cur);

    audited.push({
      ...t,
      benchmarkPriceUsd: slippageBps !== null ? benchmarkPriceUsd : null,
      executionPriceUsd,
      slippageBps,
      hiddenCostUsd,
      severity,
    });
  }

  const venueBreakdown = Array.from(venueAgg.entries())
    .map(([dex, v]) => ({
      dex,
      trades: v.trades,
      volumeUsd: v.volumeUsd,
      avgSlippageBps: v.matchedVol > 0 ? v.weightedBpsSum / v.matchedVol : 0,
      hiddenCostUsd: v.hiddenCostUsd,
    }))
    .sort((a, b) => b.volumeUsd - a.volumeUsd);

  return {
    walletAddress,
    solBalance,
    solanaSlot,
    realizedPnlUsd,
    unrealizedPnlUsd,
    totalTokensTraded,
    analyzedTradesCount: trades.length,
    matchedTradesCount,
    totalVolumeUsd,
    totalHiddenSlippageUsd,
    weightedAvgSlippageBps:
      matchedVolumeUsd > 0 ? weightedBpsNumerator / matchedVolumeUsd : 0,
    toxicFillsCount,
    venueBreakdown,
    trades: audited,
  };
}
