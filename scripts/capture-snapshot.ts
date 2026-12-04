import fs from "node:fs";
import path from "node:path";

// Load .env manually so tsx script has COINGECKO_API_KEY
const envPath = path.resolve(process.cwd(), ".env");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const idx = trimmed.indexOf("=");
    const k = trimmed.slice(0, idx).trim();
    const v = trimmed.slice(idx + 1).trim();
    if (!process.env[k]) process.env[k] = v;
  }
}

async function main() {
  // Ensure stub snapshot exists before importing coingecko.ts
  const outPath = path.resolve(process.cwd(), "src/data/live-snapshot.json");
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  if (!fs.existsSync(outPath)) {
    fs.writeFileSync(
      outPath,
      JSON.stringify({ solanaSlot: 0, pools: [], ohlcvByPool: {}, sampleTraderWallet: "", sampleWalletAudit: {} })
    );
  }

  const {
    fetchTopSolanaClmmPools,
    fetchPoolDetailAndOhlcv,
    fetchActiveSampleTraderAddress,
    fetchWalletExecutionInputs,
  } = await import("../src/lib/coingecko");

  console.log("Capturing live CoinGecko Analyst + Solana Mainnet RPC snapshot...");
  const { solanaSlot, pools } = await fetchTopSolanaClmmPools(12);
  console.log(`Fetched ${pools.length} verified pools at Solana slot #${solanaSlot}`);

  const ohlcvByPool: Record<string, unknown> = {};
  for (const p of pools.slice(0, 6)) {
    const res = await fetchPoolDetailAndOhlcv(p.address, 7);
    ohlcvByPool[p.address] = res.candles;
    console.log(`  OHLCV ${p.name} (${p.dexId}): ${res.candles.length} candles`);
  }

  const sampleTraderWallet = await fetchActiveSampleTraderAddress();
  const sampleWalletAudit = await fetchWalletExecutionInputs(sampleTraderWallet);
  console.log(`Sample active trader ${sampleTraderWallet}: ${sampleWalletAudit.trades.length} trades`);

  const payload = {
    capturedAt: new Date().toISOString(),
    solanaSlot,
    pools,
    ohlcvByPool,
    sampleTraderWallet,
    sampleWalletAudit: {
      trades: sampleWalletAudit.trades,
      poolCandlesByAddress: sampleWalletAudit.poolCandlesByAddress,
      solBalance: sampleWalletAudit.solBalance,
      solanaSlot: sampleWalletAudit.solanaSlot,
      realizedPnlUsd: sampleWalletAudit.realizedPnlUsd,
      unrealizedPnlUsd: sampleWalletAudit.unrealizedPnlUsd,
      totalTokensTraded: sampleWalletAudit.totalTokensTraded,
    },
  };

  fs.writeFileSync(outPath, JSON.stringify(payload, null, 2));
  console.log(`Saved clean snapshot (no keys) to ${outPath}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
