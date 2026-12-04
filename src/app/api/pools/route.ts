import { NextResponse } from "next/server";
import { fetchTopSolanaClmmPools, getRecentTraces } from "@/lib/coingecko";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const result = await fetchTopSolanaClmmPools(16);
    return NextResponse.json({
      ...result,
      traces: getRecentTraces(),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to fetch Solana pools" },
      { status: 500 }
    );
  }
}
