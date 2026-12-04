import { describe, expect, it } from "vitest";
import {
  computeCandleOverlap,
  computeConcentrationMultiplier,
  computeInitialPosition,
  simulateClmmPosition,
  valuePositionAtPrice,
} from "../clmm-math";
import {
  decodeMeteoraDlmmBytes,
  decodeOrcaWhirlpoolBytes,
  decodeRaydiumAmmConfigBytes,
  encodeBase58,
} from "../solana-decoder";
import { auditWalletExecution, findNearestCandleMid } from "../slippage-audit";
import type { OhlcvCandle, WalletTradeItem } from "../types";

describe("CLMM Concentrated Liquidity Math Engine", () => {
  it("splits capital evenly near geometric midpoint and conserves initial USD deposit", () => {
    const pos = computeInitialPosition(10_000, 100, 81, 121);
    expect(pos.x0 * 100 + pos.y0).toBeCloseTo(10_000, 6);
    expect(pos.baseWeightPct).toBeCloseTo(47.62, 1);
    expect(pos.quoteWeightPct).toBeCloseTo(52.38, 1);
    expect(pos.L).toBeGreaterThan(0);
  });

  it("allocates 100% base when spot <= priceMin and 100% quote when spot >= priceMax", () => {
    const below = computeInitialPosition(10_000, 80, 90, 110);
    expect(below.y0).toBe(0);
    expect(below.x0).toBeCloseTo(125, 6);
    expect(below.baseWeightPct).toBe(100);

    const above = computeInitialPosition(10_000, 120, 90, 110);
    expect(above.x0).toBe(0);
    expect(above.y0).toBeCloseTo(10_000, 6);
    expect(above.quoteWeightPct).toBe(100);
  });

  it("enforces impermanent loss <= 0 across every price shock and == 0 at initial price", () => {
    const init = computeInitialPosition(10_000, 100, 85, 115);
    const atInit = valuePositionAtPrice(init.L, 100, 85, 115);
    expect(atInit.valueUsd).toBeCloseTo(10_000, 6);

    for (const p of [50, 70, 85, 92, 99, 101, 108, 115, 140, 200]) {
      const lpVal = valuePositionAtPrice(init.L, p, 85, 115).valueUsd;
      const hodlVal = init.x0 * p + init.y0;
      expect(lpVal).toBeLessThanOrEqual(hodlVal + 1e-9);
    }
  });

  it("computes exact candle overlap fraction for in-range, out-of-range, and partial crossings", () => {
    expect(computeCandleOverlap({ low: 95, high: 105, close: 100 }, 90, 110)).toBe(1);
    expect(computeCandleOverlap({ low: 112, high: 120, close: 115 }, 90, 110)).toBe(0);
    expect(computeCandleOverlap({ low: 100, high: 120, close: 115 }, 90, 110)).toBeCloseTo(0.5, 6);
    expect(computeCandleOverlap({ low: 80, high: 100, close: 95 }, 90, 110)).toBeCloseTo(0.5, 6);
  });

  it("deducts on-chain protocol + fund fee take accurately from gross fees", () => {
    const candles: OhlcvCandle[] = Array.from({ length: 24 }, (_, i) => ({
      timestamp: 1_796_300_000 + i * 3600,
      open: 100,
      high: 102,
      low: 98,
      close: 100,
      volumeUsd: 1_000_000,
    }));

    const orcaSim = simulateClmmPosition({
      depositUsd: 10_000,
      priceMin: 92,
      priceMax: 108,
      grossFeeRate: 0.0004,
      protocolFeeShare: 0.13,
      fundFeeShare: 0,
      poolReserveUsd: 10_000_000,
      candles,
    });

    const raydiumSim = simulateClmmPosition({
      depositUsd: 10_000,
      priceMin: 92,
      priceMax: 108,
      grossFeeRate: 0.0004,
      protocolFeeShare: 0.12,
      fundFeeShare: 0.04,
      poolReserveUsd: 10_000_000,
      candles,
    });

    expect(orcaSim.inRangeTimePct).toBeCloseTo(100, 6);
    expect(orcaSim.impermanentLossUsd).toBeCloseTo(0, 6);
    expect(orcaSim.protocolCutUsd / orcaSim.grossFeesUsd).toBeCloseTo(0.13, 6);
    expect(raydiumSim.protocolCutUsd / raydiumSim.grossFeesUsd).toBeCloseTo(0.16, 6);
    expect(orcaSim.netFeesUsd).toBeGreaterThan(raydiumSim.netFeesUsd);
  });

  it("earns zero fees during completely out-of-range candles", () => {
    const candles: OhlcvCandle[] = [
      { timestamp: 1000, open: 100, high: 101, low: 99, close: 100, volumeUsd: 1_000_000 },
      { timestamp: 4600, open: 130, high: 135, low: 125, close: 130, volumeUsd: 50_000_000 },
    ];
    const sim = simulateClmmPosition({
      depositUsd: 10_000,
      priceMin: 95,
      priceMax: 105,
      grossFeeRate: 0.0004,
      protocolFeeShare: 0.13,
      poolReserveUsd: 5_000_000,
      candles,
    });
    expect(sim.series[1].inRangeFraction).toBe(0);
    expect(sim.series[1].cumulativeNetFeesUsd).toBeCloseTo(sim.series[0].cumulativeNetFeesUsd, 8);
    expect(sim.inRangeTimePct).toBeCloseTo(50, 6);
  });

  it("bounds concentration multiplier safely", () => {
    expect(computeConcentrationMultiplier(95, 105)).toBeGreaterThan(10);
    expect(computeConcentrationMultiplier(99.999, 100.001)).toBeLessThanOrEqual(60);
    expect(computeConcentrationMultiplier(10, 1000)).toBeGreaterThanOrEqual(1);
  });
});

describe("Solana Mainnet Binary Pool Decoders", () => {
  it("decodes Orca Whirlpool tickSpacing, feeRate, and protocolFeeShare", () => {
    const buf = new Uint8Array(653);
    const dv = new DataView(buf.buffer);
    dv.setUint16(41, 4, true); // tickSpacing = 4
    dv.setUint16(45, 400, true); // feeRate = 0.04%
    dv.setUint16(47, 1300, true); // protocolFee = 13.00%
    const d = decodeOrcaWhirlpoolBytes(buf);
    expect(d.tickSpacing).toBe(4);
    expect(d.grossFeeRate).toBeCloseTo(0.0004, 8);
    expect(d.protocolFeeShare).toBeCloseTo(0.13, 8);
  });

  it("decodes Raydium AmmConfig tradeFeeRate, protocolFeeRate, fundFeeRate", () => {
    const buf = new Uint8Array(117);
    const dv = new DataView(buf.buffer);
    dv.setUint32(43, 120_000, true); // 12% protocol fee
    dv.setUint32(47, 400, true); // 0.04% trade fee
    dv.setUint16(51, 1, true); // tickSpacing = 1
    dv.setUint32(53, 40_000, true); // 4% fund fee
    const d = decodeRaydiumAmmConfigBytes(buf);
    expect(d.grossFeeRate).toBeCloseTo(0.0004, 8);
    expect(d.protocolFeeShare).toBeCloseTo(0.12, 8);
    expect(d.fundFeeShare).toBeCloseTo(0.04, 8);
    expect(d.tickSpacing).toBe(1);
  });

  it("decodes Meteora DLMM baseFactor and binStep", () => {
    const buf = new Uint8Array(904);
    const dv = new DataView(buf.buffer);
    dv.setUint16(8, 10_000, true); // baseFactor
    dv.setUint16(20, 500, true); // 5% protocol share
    dv.setUint16(80, 4, true); // binStep
    const d = decodeMeteoraDlmmBytes(buf);
    expect(d.baseFactor).toBe(10_000);
    expect(d.binStep).toBe(4);
    expect(d.grossFeeRate).toBeCloseTo(0.0004, 8);
    expect(d.protocolFeeShare).toBeCloseTo(0.05, 8);
  });

  it("encodes Base58 pubkeys accurately", () => {
    const zeros = new Uint8Array([0, 0, 1]);
    expect(encodeBase58(zeros)).toBe("112");
  });
});

describe("Wallet Execution-Quality & Slippage Auditor", () => {
  it("computes positive slippage bps for adverse fills and negative for price improvement", () => {
    const candles: OhlcvCandle[] = [
      { timestamp: 1_796_364_000, open: 100, high: 100, low: 100, close: 100, volumeUsd: 500_000 },
    ];
    expect(findNearestCandleMid(1_796_364_050, candles)).toBeCloseTo(100, 6);

    const trades: WalletTradeItem[] = [
      {
        id: "t1",
        txHash: "sig1",
        blockNumber: 1,
        timestamp: new Date(1_796_364_050 * 1000).toISOString(),
        unixTime: 1_796_364_050,
        poolAddress: "POOL_A",
        poolDex: "orca",
        kind: "buy",
        fromTokenAddress: "USDC",
        toTokenAddress: "SOL",
        fromAmount: 1010,
        toAmount: 10,
        priceFromUsd: 1,
        priceToUsd: 101, // paid 1% above mid -> +100 bps adverse (toxic)
        volumeUsd: 1010,
        isAnomalous: false,
      },
      {
        id: "t2",
        txHash: "sig2",
        blockNumber: 2,
        timestamp: new Date(1_796_364_080 * 1000).toISOString(),
        unixTime: 1_796_364_080,
        poolAddress: "POOL_A",
        poolDex: "orca",
        kind: "sell",
        fromTokenAddress: "SOL",
        toTokenAddress: "USDC",
        fromAmount: 10,
        toAmount: 1002,
        priceFromUsd: 100.2, // sold 0.2% above mid -> -20 bps price improvement (optimal)
        priceToUsd: 1,
        volumeUsd: 1002,
        isAnomalous: false,
      },
    ];

    const report = auditWalletExecution({
      walletAddress: "DemoWallet111",
      trades,
      poolCandlesByAddress: { POOL_A: candles },
      solBalance: 12.5,
      solanaSlot: 477_266_000,
      realizedPnlUsd: 500,
      unrealizedPnlUsd: -50,
      totalTokensTraded: 12,
    });

    expect(report.matchedTradesCount).toBe(2);
    expect(report.trades[0].slippageBps).toBeCloseTo(100, 4);
    expect(report.trades[0].severity).toBe("toxic");
    expect(report.trades[1].slippageBps).toBeCloseTo(-20, 4);
    expect(report.trades[1].severity).toBe("optimal");
    expect(report.toxicFillsCount).toBe(1);
    expect(report.totalHiddenSlippageUsd).toBeCloseTo(10.1, 2);
  });
});
