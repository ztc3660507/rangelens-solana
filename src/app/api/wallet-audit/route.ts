import { NextRequest, NextResponse } from "next/server";
import {
  fetchActiveSampleTraderAddress,
  fetchWalletExecutionInputs,
  getRecentTraces,
} from "@/lib/coingecko";
import { auditWalletExecution } from "@/lib/slippage-audit";

export const dynamic = "force-dynamic";

const SOLANA_BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export async function GET(req: NextRequest) {
  try {
    let address = req.nextUrl.searchParams.get("address")?.trim() || "sample";
    if (address === "sample") {
      address = await fetchActiveSampleTraderAddress();
    }

    if (!SOLANA_BASE58_RE.test(address)) {
      return NextResponse.json(
        { error: "Please enter a valid Base58 Solana wallet address." },
        { status: 400 }
      );
    }

    const inputs = await fetchWalletExecutionInputs(address);
    const report = auditWalletExecution({
      walletAddress: address,
      trades: inputs.trades,
      poolCandlesByAddress: inputs.poolCandlesByAddress,
      solBalance: inputs.solBalance,
      solanaSlot: inputs.solanaSlot,
      realizedPnlUsd: inputs.realizedPnlUsd,
      unrealizedPnlUsd: inputs.unrealizedPnlUsd,
      totalTokensTraded: inputs.totalTokensTraded,
    });

    return NextResponse.json({
      mode: inputs.mode,
      report,
      traces: getRecentTraces(),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Wallet audit failed" },
      { status: 500 }
    );
  }
}
