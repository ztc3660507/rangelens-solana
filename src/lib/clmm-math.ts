import type {
  ClmmSimInput,
  ClmmSimPoint,
  ClmmSimResult,
  OhlcvCandle,
  PayoffShockPoint,
} from "./types";

/**
 * Computes exact concentrated-liquidity token amounts (x = base, y = quote) and
 * virtual liquidity L for a Uniswap v3 / Orca Whirlpool / Raydium CLMM position
 * with capital `depositUsd` deployed across [priceMin, priceMax] at spot `p0`.
 */
export function computeInitialPosition(
  depositUsd: number,
  p0: number,
  priceMin: number,
  priceMax: number
): {
  L: number;
  x0: number;
  y0: number;
  baseWeightPct: number;
  quoteWeightPct: number;
} {
  if (depositUsd <= 0) throw new Error("depositUsd must be positive");
  if (p0 <= 0 || priceMin <= 0 || priceMax <= 0) {
    throw new Error("Prices must be positive");
  }
  if (priceMin >= priceMax) {
    throw new Error("priceMin must be strictly less than priceMax");
  }

  const sqrtPa = Math.sqrt(priceMin);
  const sqrtPb = Math.sqrt(priceMax);
  const sqrtP0 = Math.sqrt(p0);

  if (p0 <= priceMin) {
    // 100% base token
    const x0 = depositUsd / p0;
    const L = x0 / (1 / sqrtPa - 1 / sqrtPb);
    return { L, x0, y0: 0, baseWeightPct: 100, quoteWeightPct: 0 };
  }

  if (p0 >= priceMax) {
    // 100% quote token
    const y0 = depositUsd;
    const L = y0 / (sqrtPb - sqrtPa);
    return { L, x0: 0, y0, baseWeightPct: 0, quoteWeightPct: 100 };
  }

  const basePerL = 1 / sqrtP0 - 1 / sqrtPb;
  const quotePerL = sqrtP0 - sqrtPa;
  const valuePerL = basePerL * p0 + quotePerL;
  const L = depositUsd / valuePerL;
  const x0 = L * basePerL;
  const y0 = L * quotePerL;
  const baseValue = x0 * p0;
  const baseWeightPct = (baseValue / depositUsd) * 100;
  const quoteWeightPct = 100 - baseWeightPct;

  return { L, x0, y0, baseWeightPct, quoteWeightPct };
}

/**
 * Exact mark-to-market value of a CLMM position (excluding collected fees) at price `p`.
 */
export function valuePositionAtPrice(
  L: number,
  p: number,
  priceMin: number,
  priceMax: number
): { x: number; y: number; valueUsd: number; inRange: boolean } {
  const sqrtPa = Math.sqrt(priceMin);
  const sqrtPb = Math.sqrt(priceMax);

  if (p <= priceMin) {
    const x = L * (1 / sqrtPa - 1 / sqrtPb);
    return { x, y: 0, valueUsd: x * p, inRange: false };
  }
  if (p >= priceMax) {
    const y = L * (sqrtPb - sqrtPa);
    return { x: 0, y, valueUsd: y, inRange: false };
  }

  const sqrtP = Math.sqrt(p);
  const x = L * (1 / sqrtP - 1 / sqrtPb);
  const y = L * (sqrtP - sqrtPa);
  return { x, y, valueUsd: x * p + y, inRange: true };
}

/**
 * Capital efficiency multiplier of concentrated range [priceMin, priceMax]
 * relative to a full-range [0, infinity) constant-product position at the midpoint.
 * M = 1 / (1 - (priceMin / priceMax)^(1/4)).
 * Capped conservatively at 60x to prevent unrealistic tick-width blowups.
 */
export function computeConcentrationMultiplier(
  priceMin: number,
  priceMax: number
): number {
  const ratio = priceMin / priceMax;
  if (ratio <= 0 || ratio >= 1) return 1;
  const raw = 1 / (1 - Math.pow(ratio, 0.25));
  return Math.min(Math.max(raw, 1), 60);
}

/**
 * Computes the fraction [0, 1] of an OHLCV candle's [low, high] span that
 * overlaps with the active LP range [priceMin, priceMax].
 */
export function computeCandleOverlap(
  candle: Pick<OhlcvCandle, "low" | "high" | "close">,
  priceMin: number,
  priceMax: number
): number {
  const lo = Math.min(candle.low, candle.high);
  const hi = Math.max(candle.low, candle.high);
  if (hi <= priceMin || lo >= priceMax) return 0;
  if (hi === lo) {
    return candle.close >= priceMin && candle.close <= priceMax ? 1 : 0;
  }
  const overlapLow = Math.max(lo, priceMin);
  const overlapHigh = Math.min(hi, priceMax);
  return Math.max(0, Math.min(1, (overlapHigh - overlapLow) / (hi - lo)));
}

/**
 * Simulates a concentrated LP position over real chronological CoinGecko OHLCV candles,
 * explicitly accounting for on-chain protocol + fund fee cuts decoded from Solana RPC.
 */
export function simulateClmmPosition(input: ClmmSimInput): ClmmSimResult {
  const {
    depositUsd,
    priceMin,
    priceMax,
    grossFeeRate,
    protocolFeeShare,
    fundFeeShare = 0,
    poolReserveUsd,
    poolActiveLiquidityFraction = 0.35,
  } = input;

  if (!input.candles.length) {
    throw new Error("At least one OHLCV candle is required for simulation");
  }

  // Ensure strictly chronological order (oldest -> newest)
  const candles = [...input.candles].sort((a, b) => a.timestamp - b.timestamp);
  const initialPrice = candles[0].open > 0 ? candles[0].open : candles[0].close;
  const finalPrice = candles[candles.length - 1].close;

  const init = computeInitialPosition(depositUsd, initialPrice, priceMin, priceMax);
  const concentrationMultiplier = computeConcentrationMultiplier(priceMin, priceMax);

  // Competing LPs in modern Solana CLMM/DLMM pools are also concentrated around spot.
  // `poolActiveLiquidityFraction` controls the implied competing pool concentration:
  // default 0.35 corresponds to competing LPs averaging ~±12% active width (M_comp ~ 16.9x),
  // calibrated so matching the pool's median concentration yields ~1.0x relative fee capture.
  const clampedFrac = Math.max(0.1, Math.min(1, poolActiveLiquidityFraction));
  const impliedCompetingHalfWidth = 0.04 + clampedFrac * 0.24; // 0.35 -> ~12.4% avg competing range
  const competingMultiplier = computeConcentrationMultiplier(
    1 - impliedCompetingHalfWidth,
    1 + impliedCompetingHalfWidth
  );
  const userEffectiveCapital = depositUsd * concentrationMultiplier;
  const poolEffectiveActiveDepth =
    Math.max(poolReserveUsd, depositUsd) * competingMultiplier;
  const effectiveLiquidityShare = Math.min(
    0.5,
    userEffectiveCapital / (poolEffectiveActiveDepth + userEffectiveCapital)
  );

  const totalTakeShare = Math.min(0.95, Math.max(0, protocolFeeShare + fundFeeShare));
  const netLpShare = 1 - totalTakeShare;

  let cumulativeGrossFeesUsd = 0;
  let cumulativeProtocolCutUsd = 0;
  let cumulativeNetFeesUsd = 0;
  let inRangeHours = 0;
  let peakTotalValue = depositUsd;
  let maxDrawdownPct = 0;

  const series: ClmmSimPoint[] = [];

  for (const c of candles) {
    const overlap = computeCandleOverlap(c, priceMin, priceMax);
    inRangeHours += overlap;

    const activeVolumeUsd = Math.max(0, c.volumeUsd) * overlap;
    const grossFeeThisCandle = activeVolumeUsd * grossFeeRate * effectiveLiquidityShare;
    const protocolCutThisCandle = grossFeeThisCandle * totalTakeShare;
    const netFeeThisCandle = grossFeeThisCandle * netLpShare;

    cumulativeGrossFeesUsd += grossFeeThisCandle;
    cumulativeProtocolCutUsd += protocolCutThisCandle;
    cumulativeNetFeesUsd += netFeeThisCandle;

    const mark = valuePositionAtPrice(init.L, c.close, priceMin, priceMax);
    const hodlValueUsd = init.x0 * c.close + init.y0;
    const impermanentLossUsd = mark.valueUsd - hodlValueUsd;
    const impermanentLossPct = hodlValueUsd > 0 ? (impermanentLossUsd / hodlValueUsd) * 100 : 0;
    const totalLpValueUsd = mark.valueUsd + cumulativeNetFeesUsd;
    const netVsHodlUsd = totalLpValueUsd - hodlValueUsd;

    if (totalLpValueUsd > peakTotalValue) peakTotalValue = totalLpValueUsd;
    const ddPct = peakTotalValue > 0 ? ((peakTotalValue - totalLpValueUsd) / peakTotalValue) * 100 : 0;
    if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;

    series.push({
      timestamp: c.timestamp,
      price: c.close,
      high: c.high,
      low: c.low,
      volumeUsd: c.volumeUsd,
      inRangeFraction: overlap,
      lpValueExclFeesUsd: mark.valueUsd,
      hodlValueUsd,
      impermanentLossUsd,
      impermanentLossPct,
      cumulativeGrossFeesUsd,
      cumulativeProtocolCutUsd,
      cumulativeNetFeesUsd,
      totalLpValueUsd,
      netVsHodlUsd,
    });
  }

  // Infer exact horizon duration in hours
  const spanSeconds =
    candles.length > 1
      ? Math.max(3600, candles[candles.length - 1].timestamp - candles[0].timestamp + 3600)
      : 3600;
  const horizonHours = spanSeconds / 3600;
  const annualizationFactor = (24 * 365) / horizonHours;

  const last = series[series.length - 1];
  const grossFeeAprPct = (cumulativeGrossFeesUsd / depositUsd) * annualizationFactor * 100;
  const netFeeAprPct = (cumulativeNetFeesUsd / depositUsd) * annualizationFactor * 100;
  const inRangeTimePct = (inRangeHours / candles.length) * 100;
  const netVsHodlPct = last.hodlValueUsd > 0 ? (last.netVsHodlUsd / last.hodlValueUsd) * 100 : 0;
  const totalReturnPct = ((last.totalLpValueUsd - depositUsd) / depositUsd) * 100;

  // Break-even daily Volume/TVL needed for net fees to offset observed IL over the horizon
  const absIlUsd = Math.abs(Math.min(0, last.impermanentLossUsd));
  const horizonDays = Math.max(1 / 24, horizonHours / 24);
  const netFeePerUnitVolToTvlPerDay =
    poolReserveUsd * grossFeeRate * netLpShare * effectiveLiquidityShare;
  const breakEvenDailyVolToTvl =
    netFeePerUnitVolToTvlPerDay > 0
      ? absIlUsd / (horizonDays * netFeePerUnitVolToTvlPerDay)
      : 0;

  const feeToIlRatio =
    absIlUsd > 0.01 ? cumulativeNetFeesUsd / absIlUsd : null;

  // Payoff sensitivity curve from -40% to +40% around current finalPrice
  const payoffCurve: PayoffShockPoint[] = [];
  const baseRef = finalPrice;
  const shockInit = computeInitialPosition(depositUsd, baseRef, priceMin, priceMax);
  for (let shockPct = -40; shockPct <= 40; shockPct += 2.5) {
    const p = baseRef * (1 + shockPct / 100);
    const pos = valuePositionAtPrice(shockInit.L, p, priceMin, priceMax);
    const hodl = shockInit.x0 * p + shockInit.y0;
    const ilUsd = pos.valueUsd - hodl;
    const ilPct = hodl > 0 ? (ilUsd / hodl) * 100 : 0;
    payoffCurve.push({
      shockPct,
      price: p,
      lpValueUsd: pos.valueUsd,
      hodlValueUsd: hodl,
      ilUsd,
      ilPct,
      inRange: pos.inRange,
    });
  }

  return {
    initialPrice,
    finalPrice,
    priceMin,
    priceMax,
    depositUsd,
    initialBaseAmount: init.x0,
    initialQuoteAmount: init.y0,
    initialBaseWeightPct: init.baseWeightPct,
    initialQuoteWeightPct: init.quoteWeightPct,
    liquidityL: init.L,
    concentrationMultiplier,
    effectiveLiquidityShare,
    horizonHours,
    inRangeHours,
    inRangeTimePct,
    grossFeesUsd: cumulativeGrossFeesUsd,
    protocolCutUsd: cumulativeProtocolCutUsd,
    netFeesUsd: cumulativeNetFeesUsd,
    grossFeeAprPct,
    netFeeAprPct,
    finalLpExclFeesUsd: last.lpValueExclFeesUsd,
    finalHodlUsd: last.hodlValueUsd,
    finalTotalLpUsd: last.totalLpValueUsd,
    impermanentLossUsd: last.impermanentLossUsd,
    impermanentLossPct: last.impermanentLossPct,
    netVsHodlUsd: last.netVsHodlUsd,
    netVsHodlPct,
    totalReturnPct,
    maxDrawdownPct,
    breakEvenDailyVolToTvl,
    feeToIlRatio,
    series,
    payoffCurve,
  };
}
