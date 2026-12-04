import {
  decodeSolanaPoolsOnchain,
  defaultOnchainFallback,
  fetchSolanaWalletBalance,
} from "./solana-decoder";
import type {
  ApiTraceEntry,
  DexVenue,
  OhlcvCandle,
  PoolRecord,
  TokenSummary,
  WalletTradeItem,
} from "./types";
import snapshotData from "@/data/live-snapshot.json";

const CG_BASE = "https://pro-api.coingecko.com/api/v3";

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry<unknown>>();
const traceBuffer: ApiTraceEntry[] = [];

function recordTrace(entry: ApiTraceEntry) {
  traceBuffer.unshift(entry);
  if (traceBuffer.length > 40) traceBuffer.pop();
}

export function getRecentTraces(): ApiTraceEntry[] {
  return traceBuffer.slice(0, 25);
}

export function hasLiveApiKey(): boolean {
  const k = process.env.COINGECKO_API_KEY?.trim();
  return Boolean(k && k !== "your_coingecko_pro_api_key_here");
}

async function cgFetch<T>(path: string, ttlMs = 45_000): Promise<{ data: T; cached: boolean }> {
  const now = Date.now();
  const hit = cache.get(path) as CacheEntry<T> | undefined;
  if (hit && hit.expiresAt > now) {
    recordTrace({
      source: "coingecko-analyst",
      endpoint: path,
      status: 200,
      latencyMs: 1,
      cached: true,
      timestamp: new Date().toISOString(),
    });
    return { data: hit.value, cached: true };
  }

  const key = process.env.COINGECKO_API_KEY?.trim();
  if (!key) {
    throw new Error("COINGECKO_API_KEY not configured");
  }

  const t0 = Date.now();
  const res = await fetch(`${CG_BASE}${path}`, {
    headers: {
      "x-cg-pro-api-key": key,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(18_000),
  });
  const latencyMs = Date.now() - t0;

  recordTrace({
    source: "coingecko-analyst",
    endpoint: path,
    status: res.status,
    latencyMs,
    cached: false,
    timestamp: new Date().toISOString(),
  });

  if (!res.ok) {
    throw new Error(`CoinGecko API HTTP ${res.status} on ${path}`);
  }

  const data = (await res.json()) as T;
  cache.set(path, { value: data, expiresAt: now + ttlMs });
  return { data, cached: false };
}

function classifyDex(dexId: string): DexVenue {
  const d = (dexId || "").toLowerCase();
  if (d.includes("orca")) return "orca";
  if (d.includes("raydium")) return "raydium-clmm";
  if (d.includes("meteora")) return "meteora";
  return "other";
}

function num(v: unknown, fallback = 0): number {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const n = Number.parseFloat(v);
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

interface RawPoolItem {
  id: string;
  attributes: Record<string, unknown>;
  relationships?: {
    base_token?: { data?: { id?: string } };
    quote_token?: { data?: { id?: string } };
    dex?: { data?: { id?: string } };
  };
}

interface RawIncludedItem {
  id: string;
  type: string;
  attributes: Record<string, unknown>;
}

function parsePoolItems(
  items: RawPoolItem[],
  included: RawIncludedItem[] = []
): PoolRecord[] {
  const tokenMap = new Map<string, TokenSummary>();
  for (const inc of included) {
    if (inc.type === "token") {
      const a = inc.attributes;
      tokenMap.set(inc.id, {
        address: String(a.address ?? inc.id.replace(/^solana_/, "")),
        symbol: String(a.symbol ?? "TOKEN"),
        name: String(a.name ?? "Solana Token"),
        decimals: num(a.decimals, 6),
        imageUrl: (a.image_url as string) || null,
        coingeckoCoinId: (a.coingecko_coin_id as string) || null,
      });
    }
  }

  return items.map((p) => {
    const a = p.attributes;
    const baseId = p.relationships?.base_token?.data?.id ?? "";
    const quoteId = p.relationships?.quote_token?.data?.id ?? "";
    const dexId = p.relationships?.dex?.data?.id ?? "unknown";
    const nameStr = String(a.name ?? "UNKNOWN / USDC");
    const [symA, symB] = nameStr.split("/").map((s) => s.trim());

    const baseToken: TokenSummary = tokenMap.get(baseId) ?? {
      address: baseId.replace(/^solana_/, ""),
      symbol: symA || "BASE",
      name: symA || "Base Token",
      decimals: 9,
    };
    const quoteToken: TokenSummary = tokenMap.get(quoteId) ?? {
      address: quoteId.replace(/^solana_/, ""),
      symbol: symB || "QUOTE",
      name: symB || "Quote Token",
      decimals: 6,
    };

    const volObj = (a.volume_usd as Record<string, unknown>) ?? {};
    const chgObj = (a.price_change_percentage as Record<string, unknown>) ?? {};
    const txn24 =
      ((a.transactions as Record<string, Record<string, unknown>>)?.h24) ?? {};

    const reserveUsd = num(a.reserve_in_usd);
    const volume24hUsd = num(volObj.h24);
    const volToTvl24h = reserveUsd > 0 ? volume24hUsd / reserveUsd : 0;

    // Spoofed/wash pool guard: catches fake >$100M TVL pools with near-zero turnover
    let sanityFlag: PoolRecord["sanityFlag"] = "verified";
    if (reserveUsd > 100_000_000 && volToTvl24h < 0.02) {
      sanityFlag = "anomalous-tvl";
    } else if (reserveUsd < 25_000) {
      sanityFlag = "low-liquidity";
    }

    const dexVenue = classifyDex(dexId);

    return {
      address: String(a.address ?? p.id.replace(/^solana_/, "")),
      name: nameStr,
      dexId,
      dexVenue,
      baseToken,
      quoteToken,
      basePriceUsd: num(a.base_token_price_usd),
      quotePriceUsd: num(a.quote_token_price_usd),
      priceBaseInQuote: num(a.base_token_price_quote_token, num(a.base_token_price_usd)),
      reserveUsd,
      volume24hUsd,
      volume6hUsd: num(volObj.h6),
      volume1hUsd: num(volObj.h1),
      priceChange24hPct: num(chgObj.h24),
      txns24h: {
        buys: num(txn24.buys),
        sells: num(txn24.sells),
        uniqueTraders: num(txn24.unique_traders),
      },
      poolCreatedAt: (a.pool_created_at as string) || null,
      coingeckoFeePct:
        a.pool_fee_percentage != null ? num(a.pool_fee_percentage) : null,
      volToTvl24h,
      sanityFlag,
    };
  });
}

export async function fetchTopSolanaClmmPools(limit = 16): Promise<{
  mode: "live" | "snapshot-replay";
  solanaSlot: number;
  pools: PoolRecord[];
}> {
  if (!hasLiveApiKey()) {
    recordTrace({
      source: "snapshot-replay",
      endpoint: "/onchain/pools/megafilter (replay snapshot)",
      status: 200,
      latencyMs: 2,
      cached: true,
      timestamp: new Date().toISOString(),
    });
    const snap = snapshotData as unknown as {
      solanaSlot: number;
      pools: PoolRecord[];
    };
    return {
      mode: "snapshot-replay",
      solanaSlot: snap.solanaSlot,
      pools: snap.pools.slice(0, limit),
    };
  }

  const { data } = await cgFetch<{
    data: RawPoolItem[];
    included?: RawIncludedItem[];
  }>(
    "/onchain/pools/megafilter?networks=solana&dexes=raydium-clmm,orca,meteora&sort=h24_volume_usd_desc&page=1&include=base_token,quote_token,dex",
    45_000
  );

  const parsed = parsePoolItems(data.data ?? [], data.included ?? [])
    .filter((p) => p.sanityFlag !== "anomalous-tvl" && p.reserveUsd >= 50_000)
    .slice(0, limit);

  let solanaSlot = 0;
  try {
    const t0 = Date.now();
    const { slot, decoded } = await decodeSolanaPoolsOnchain(
      parsed.map((p) => p.address)
    );
    solanaSlot = slot;
    recordTrace({
      source: "solana-mainnet-rpc",
      endpoint: `getMultipleAccounts (${parsed.length} pools + Raydium AmmConfig)`,
      status: 200,
      latencyMs: Date.now() - t0,
      cached: false,
      timestamp: new Date().toISOString(),
    });
    for (const p of parsed) {
      p.onchain = decoded[p.address] ?? defaultOnchainFallback(p.dexVenue, slot);
    }
  } catch {
    for (const p of parsed) {
      p.onchain = defaultOnchainFallback(p.dexVenue, 0);
    }
  }

  return { mode: "live", solanaSlot, pools: parsed };
}

export async function fetchPoolDetailAndOhlcv(
  poolAddress: string,
  days: 7 | 30 = 7
): Promise<{
  mode: "live" | "snapshot-replay";
  pool: PoolRecord;
  candles: OhlcvCandle[];
}> {
  const limit = days === 30 ? 720 : 168;

  if (!hasLiveApiKey()) {
    const snap = snapshotData as unknown as {
      pools: PoolRecord[];
      ohlcvByPool: Record<string, OhlcvCandle[]>;
    };
    const pool =
      snap.pools.find((p) => p.address === poolAddress) ?? snap.pools[0];
    const candles = snap.ohlcvByPool[pool.address] ?? Object.values(snap.ohlcvByPool)[0] ?? [];
    return {
      mode: "snapshot-replay",
      pool,
      candles: candles.slice(-limit),
    };
  }

  const [{ data: poolResp }, { data: ohlcvResp }] = await Promise.all([
    cgFetch<{ data: RawPoolItem; included?: RawIncludedItem[] }>(
      `/onchain/networks/solana/pools/${poolAddress}?include=base_token,quote_token,dex`,
      45_000
    ),
    cgFetch<{ data: { attributes: { ohlcv_list: number[][] } } }>(
      `/onchain/networks/solana/pools/${poolAddress}/ohlcv/hour?aggregate=1&limit=${limit}&currency=usd`,
      90_000
    ),
  ]);

  const parsed = parsePoolItems([poolResp.data], poolResp.included ?? [])[0];
  try {
    const t0 = Date.now();
    const { slot, decoded } = await decodeSolanaPoolsOnchain([parsed.address]);
    recordTrace({
      source: "solana-mainnet-rpc",
      endpoint: `decodePool(${parsed.address.slice(0, 8)}...)`,
      status: 200,
      latencyMs: Date.now() - t0,
      cached: false,
      timestamp: new Date().toISOString(),
    });
    parsed.onchain = decoded[parsed.address] ?? defaultOnchainFallback(parsed.dexVenue, slot);
  } catch {
    parsed.onchain = defaultOnchainFallback(parsed.dexVenue, 0);
  }

  const rawList = ohlcvResp.data?.attributes?.ohlcv_list ?? [];
  const candles: OhlcvCandle[] = rawList
    .map((row) => ({
      timestamp: Number(row[0]),
      open: Number(row[1]),
      high: Number(row[2]),
      low: Number(row[3]),
      close: Number(row[4]),
      volumeUsd: Number(row[5]),
    }))
    .filter((c) => Number.isFinite(c.close) && c.close > 0)
    .sort((a, b) => a.timestamp - b.timestamp);

  return { mode: "live", pool: parsed, candles };
}

export async function fetchWalletExecutionInputs(walletAddress: string): Promise<{
  mode: "live" | "snapshot-replay";
  trades: WalletTradeItem[];
  poolCandlesByAddress: Record<string, OhlcvCandle[]>;
  solBalance: number | null;
  solanaSlot: number | null;
  realizedPnlUsd: number | null;
  unrealizedPnlUsd: number | null;
  totalTokensTraded: number | null;
}> {
  if (!hasLiveApiKey()) {
    const snap = snapshotData as unknown as {
      sampleWalletAudit: {
        trades: WalletTradeItem[];
        poolCandlesByAddress: Record<string, OhlcvCandle[]>;
        solBalance: number | null;
        solanaSlot: number | null;
        realizedPnlUsd: number | null;
        unrealizedPnlUsd: number | null;
        totalTokensTraded: number | null;
      };
    };
    return {
      mode: "snapshot-replay",
      ...snap.sampleWalletAudit,
    };
  }

  const [tradesRes, pnlRes, balRes] = await Promise.allSettled([
    cgFetch<{ data: Array<{ id: string; attributes: Record<string, unknown> }> }>(
      `/onchain/networks/solana/wallets/${walletAddress}/trades`,
      45_000
    ),
    cgFetch<{ data: { attributes: Record<string, unknown> } }>(
      `/onchain/wallets/${walletAddress}/pnl?networks=solana`,
      60_000
    ),
    fetchSolanaWalletBalance(walletAddress),
  ]);

  const rawTrades =
    tradesRes.status === "fulfilled" ? tradesRes.value.data.data ?? [] : [];

  const trades: WalletTradeItem[] = rawTrades.slice(0, 40).map((item) => {
    const a = item.attributes;
    const ts = String(a.block_timestamp ?? new Date().toISOString());
    return {
      id: item.id,
      txHash: String(a.tx_hash ?? ""),
      blockNumber: num(a.block_number),
      timestamp: ts,
      unixTime: Math.floor(new Date(ts).getTime() / 1000),
      poolAddress: String(a.pool_address ?? ""),
      poolDex: String(a.pool_dex ?? "solana"),
      kind: a.kind === "sell" ? "sell" : "buy",
      fromTokenAddress: String(a.from_token_address ?? ""),
      toTokenAddress: String(a.to_token_address ?? ""),
      fromAmount: num(a.from_token_amount),
      toAmount: num(a.to_token_amount),
      priceFromUsd: num(a.price_from_in_usd),
      priceToUsd: num(a.price_to_in_usd),
      volumeUsd: num(a.volume_in_usd),
      isAnomalous: Boolean(a.is_anomalous),
    };
  });

  // Fetch OHLCV for top 6 most-traded pools in this wallet's history in parallel
  const poolCounts = new Map<string, number>();
  for (const t of trades) {
    if (t.poolAddress) {
      poolCounts.set(t.poolAddress, (poolCounts.get(t.poolAddress) ?? 0) + 1);
    }
  }
  const topPoolAddrs = Array.from(poolCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([addr]) => addr);

  const poolCandlesByAddress: Record<string, OhlcvCandle[]> = {};
  await Promise.allSettled(
    topPoolAddrs.map(async (addr) => {
      const { data } = await cgFetch<{
        data: { attributes: { ohlcv_list: number[][] } };
      }>(
        `/onchain/networks/solana/pools/${addr}/ohlcv/minute?aggregate=5&limit=180&currency=usd`,
        60_000
      );
      const list = (data.data?.attributes?.ohlcv_list ?? []).map((r) => ({
        timestamp: Number(r[0]),
        open: Number(r[1]),
        high: Number(r[2]),
        low: Number(r[3]),
        close: Number(r[4]),
        volumeUsd: Number(r[5]),
      }));
      poolCandlesByAddress[addr] = list;
    })
  );

  const pnlAttrs =
    pnlRes.status === "fulfilled" ? pnlRes.value.data.data?.attributes : null;
  const bal = balRes.status === "fulfilled" ? balRes.value : null;

  return {
    mode: "live",
    trades,
    poolCandlesByAddress,
    solBalance: bal?.solBalance ?? null,
    solanaSlot: bal?.slot ?? null,
    realizedPnlUsd: pnlAttrs ? num(pnlAttrs.total_realized_pnl_usd) : null,
    unrealizedPnlUsd: pnlAttrs ? num(pnlAttrs.total_unrealized_pnl_usd) : null,
    totalTokensTraded: pnlAttrs ? num(pnlAttrs.total_tokens) : null,
  };
}

export async function fetchActiveSampleTraderAddress(): Promise<string> {
  if (!hasLiveApiKey()) {
    const snap = snapshotData as unknown as { sampleTraderWallet: string };
    return snap.sampleTraderWallet;
  }
  try {
    const { data } = await cgFetch<{
      data: Array<{ attributes: { tx_from_address?: string; volume_in_usd?: string } }>;
    }>(
      "/onchain/networks/solana/pools/Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE/trades",
      60_000
    );
    const pick = (data.data ?? []).find(
      (t) =>
        t.attributes?.tx_from_address &&
        num(t.attributes?.volume_in_usd) >= 500
    );
    if (pick?.attributes?.tx_from_address) {
      return pick.attributes.tx_from_address;
    }
  } catch {
    // fallback below
  }
  const snap = snapshotData as unknown as { sampleTraderWallet: string };
  return snap.sampleTraderWallet;
}
