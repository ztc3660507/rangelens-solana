export type DexVenue = "orca" | "raydium-clmm" | "meteora" | "other";

export interface TokenSummary {
  address: string;
  symbol: string;
  name: string;
  decimals: number;
  imageUrl?: string | null;
  coingeckoCoinId?: string | null;
}

export interface DecodedOnchainPoolState {
  verified: boolean;
  slot: number;
  programId: string;
  protocolLabel: string;
  accountLength: number;
  lamports: number;
  grossFeeRate: number; // decimal e.g. 0.0004 for 0.04%
  protocolFeeShare: number; // fraction of gross fee taken by protocol/fund, e.g. 0.13
  fundFeeShare: number; // additional fund share (Raydium), e.g. 0.04
  netLpFeeShare: number; // 1 - protocolFeeShare - fundFeeShare
  tickSpacing?: number | null;
  binStep?: number | null;
  ammConfigAddress?: string | null;
  feeSource: "solana-mainnet-rpc" | "dex-default";
}

export interface PoolRecord {
  address: string;
  name: string;
  dexId: string;
  dexVenue: DexVenue;
  baseToken: TokenSummary;
  quoteToken: TokenSummary;
  basePriceUsd: number;
  quotePriceUsd: number;
  priceBaseInQuote: number;
  reserveUsd: number;
  volume24hUsd: number;
  volume6hUsd: number;
  volume1hUsd: number;
  priceChange24hPct: number;
  txns24h: {
    buys: number;
    sells: number;
    uniqueTraders: number;
  };
  poolCreatedAt: string | null;
  coingeckoFeePct: number | null;
  onchain?: DecodedOnchainPoolState;
  volToTvl24h: number;
  sanityFlag: "verified" | "low-liquidity" | "anomalous-tvl";
}

export interface OhlcvCandle {
  timestamp: number; // unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volumeUsd: number;
}

export interface ClmmSimInput {
  depositUsd: number;
  priceMin: number;
  priceMax: number;
  grossFeeRate: number; // e.g. 0.0004
  protocolFeeShare: number; // e.g. 0.13
  fundFeeShare?: number; // e.g. 0.04
  poolReserveUsd: number;
  /** Assumed fraction of pool TVL that is actively concentrated near spot (0.15 - 1.0). */
  poolActiveLiquidityFraction?: number;
  candles: OhlcvCandle[];
}

export interface ClmmSimPoint {
  timestamp: number;
  price: number;
  high: number;
  low: number;
  volumeUsd: number;
  inRangeFraction: number;
  lpValueExclFeesUsd: number;
  hodlValueUsd: number;
  impermanentLossUsd: number;
  impermanentLossPct: number;
  cumulativeGrossFeesUsd: number;
  cumulativeProtocolCutUsd: number;
  cumulativeNetFeesUsd: number;
  totalLpValueUsd: number;
  netVsHodlUsd: number;
}

export interface PayoffShockPoint {
  shockPct: number;
  price: number;
  lpValueUsd: number;
  hodlValueUsd: number;
  ilUsd: number;
  ilPct: number;
  inRange: boolean;
}

export interface ClmmSimResult {
  initialPrice: number;
  finalPrice: number;
  priceMin: number;
  priceMax: number;
  depositUsd: number;
  initialBaseAmount: number;
  initialQuoteAmount: number;
  initialBaseWeightPct: number;
  initialQuoteWeightPct: number;
  liquidityL: number;
  concentrationMultiplier: number;
  effectiveLiquidityShare: number;
  horizonHours: number;
  inRangeHours: number;
  inRangeTimePct: number;
  grossFeesUsd: number;
  protocolCutUsd: number;
  netFeesUsd: number;
  grossFeeAprPct: number;
  netFeeAprPct: number;
  finalLpExclFeesUsd: number;
  finalHodlUsd: number;
  finalTotalLpUsd: number;
  impermanentLossUsd: number;
  impermanentLossPct: number;
  netVsHodlUsd: number;
  netVsHodlPct: number;
  totalReturnPct: number;
  maxDrawdownPct: number;
  breakEvenDailyVolToTvl: number;
  feeToIlRatio: number | null;
  series: ClmmSimPoint[];
  payoffCurve: PayoffShockPoint[];
}

export interface VenueComparisonRow {
  pool: PoolRecord;
  simulation: ClmmSimResult;
  netScore: number;
}

export interface WalletTradeItem {
  id: string;
  txHash: string;
  blockNumber: number;
  timestamp: string;
  unixTime: number;
  poolAddress: string;
  poolDex: string;
  kind: "buy" | "sell";
  fromTokenAddress: string;
  toTokenAddress: string;
  fromAmount: number;
  toAmount: number;
  priceFromUsd: number;
  priceToUsd: number;
  volumeUsd: number;
  isAnomalous: boolean;
}

export interface AuditedTrade extends WalletTradeItem {
  benchmarkPriceUsd: number | null;
  executionPriceUsd: number;
  slippageBps: number | null; // positive = adverse slippage (paid worse than mid), negative = improvement
  hiddenCostUsd: number | null;
  severity: "optimal" | "normal" | "elevated" | "toxic" | "unmatched";
}

export interface WalletAuditReport {
  walletAddress: string;
  solBalance: number | null;
  solanaSlot: number | null;
  realizedPnlUsd: number | null;
  unrealizedPnlUsd: number | null;
  totalTokensTraded: number | null;
  analyzedTradesCount: number;
  matchedTradesCount: number;
  totalVolumeUsd: number;
  totalHiddenSlippageUsd: number;
  weightedAvgSlippageBps: number;
  toxicFillsCount: number;
  venueBreakdown: Array<{
    dex: string;
    trades: number;
    volumeUsd: number;
    avgSlippageBps: number;
    hiddenCostUsd: number;
  }>;
  trades: AuditedTrade[];
}

export interface ApiTraceEntry {
  source: "coingecko-analyst" | "solana-mainnet-rpc" | "snapshot-replay";
  endpoint: string;
  status: number;
  latencyMs: number;
  cached: boolean;
  timestamp: string;
}
