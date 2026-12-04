import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  Connection,
  PublicKey,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import { simulateClmmPosition } from "@/lib/clmm-math";
import { fetchPoolDetailAndOhlcv } from "@/lib/coingecko";

export const dynamic = "force-dynamic";

const MEMO_PROGRAM_ID = new PublicKey(
  "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr"
);

const ACTION_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids",
  "X-Action-Version": "2.2.1",
  "X-Blockchain-Ids": "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: ACTION_HEADERS });
}

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const poolAddr =
      sp.get("pool") || "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE";
    const deposit = Math.max(100, Number(sp.get("deposit") || 10000));
    const { pool, candles } = await fetchPoolDetailAndOhlcv(poolAddr, 7);
    const spot = candles[candles.length - 1]?.close || pool.basePriceUsd || 66;
    const priceMin = Number(sp.get("min")) || Number((spot * 0.92).toFixed(2));
    const priceMax = Number(sp.get("max")) || Number((spot * 1.08).toFixed(2));

    const sim = simulateClmmPosition({
      depositUsd: deposit,
      priceMin,
      priceMax,
      grossFeeRate: pool.onchain?.grossFeeRate ?? 0.0004,
      protocolFeeShare: pool.onchain?.protocolFeeShare ?? 0.13,
      fundFeeShare: pool.onchain?.fundFeeShare ?? 0,
      poolReserveUsd: pool.reserveUsd,
      candles,
    });

    const feePct = ((pool.onchain?.grossFeeRate ?? 0.0004) * 100).toFixed(2);
    const netShare = ((pool.onchain?.netLpFeeShare ?? 0.87) * 100).toFixed(0);
    const origin = req.nextUrl.origin;

    return NextResponse.json(
      {
        type: "action",
        icon: `${origin}/icon.svg`,
        title: `RangeLens Risk Audit: ${pool.name} (${pool.onchain?.protocolLabel || pool.dexId})`,
        description: `7D Backtest [$${priceMin.toFixed(2)} – $${priceMax.toFixed(2)}] on $${deposit.toLocaleString()} capital | Net Fee APR: ${sim.netFeeAprPct.toFixed(1)}% (after ${100 - Number(netShare)}% on-chain protocol take on ${feePct}% fee) | IL: ${sim.impermanentLossPct.toFixed(2)}% | In-Range: ${sim.inRangeTimePct.toFixed(1)}%. Data by CoinGecko API + Solana Mainnet RPC.`,
        label: "Attest Risk Audit On-Chain (SPL Memo)",
        links: {
          actions: [
            {
              label: "Sign 0-SOL Risk Attestation Memo",
              href: `/api/actions/audit?pool=${encodeURIComponent(pool.address)}&deposit=${deposit}&min=${priceMin}&max=${priceMax}`,
            },
          ],
        },
      },
      { headers: ACTION_HEADERS }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Blink GET failed" },
      { status: 500, headers: ACTION_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { account?: string };
    if (!body?.account) {
      return NextResponse.json(
        { error: "Missing signer `account` public key in Blink POST body" },
        { status: 400, headers: ACTION_HEADERS }
      );
    }

    const signer = new PublicKey(body.account);
    const sp = req.nextUrl.searchParams;
    const poolAddr =
      sp.get("pool") || "Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE";
    const deposit = Math.max(100, Number(sp.get("deposit") || 10000));
    const { pool, candles } = await fetchPoolDetailAndOhlcv(poolAddr, 7);
    const spot = candles[candles.length - 1]?.close || pool.basePriceUsd || 66;
    const priceMin = Number(sp.get("min")) || Number((spot * 0.92).toFixed(2));
    const priceMax = Number(sp.get("max")) || Number((spot * 1.08).toFixed(2));

    const sim = simulateClmmPosition({
      depositUsd: deposit,
      priceMin,
      priceMax,
      grossFeeRate: pool.onchain?.grossFeeRate ?? 0.0004,
      protocolFeeShare: pool.onchain?.protocolFeeShare ?? 0.13,
      fundFeeShare: pool.onchain?.fundFeeShare ?? 0,
      poolReserveUsd: pool.reserveUsd,
      candles,
    });

    const digest = crypto
      .createHash("sha256")
      .update(
        JSON.stringify({
          pool: pool.address,
          slot: pool.onchain?.slot ?? 0,
          range: [priceMin, priceMax],
          netFeeAprPct: Number(sim.netFeeAprPct.toFixed(2)),
          ilPct: Number(sim.impermanentLossPct.toFixed(3)),
        })
      )
      .digest("hex")
      .slice(0, 16);

    const memoText = `RangeLens|pool=${pool.address.slice(0, 8)}|rng=${priceMin.toFixed(2)}-${priceMax.toFixed(2)}|netAPR=${sim.netFeeAprPct.toFixed(1)}%|IL=${sim.impermanentLossPct.toFixed(2)}%|sha=${digest}`;

    const connection = new Connection(
      process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com",
      "confirmed"
    );
    const { blockhash } = await connection.getLatestBlockhash("confirmed");

    const tx = new Transaction({
      feePayer: signer,
      recentBlockhash: blockhash,
    }).add(
      new TransactionInstruction({
        programId: MEMO_PROGRAM_ID,
        keys: [{ pubkey: signer, isSigner: true, isWritable: false }],
        data: Buffer.from(memoText, "utf8"),
      })
    );

    const serialized = tx
      .serialize({ requireAllSignatures: false, verifySignatures: false })
      .toString("base64");

    return NextResponse.json(
      {
        type: "transaction",
        transaction: serialized,
        message: `Attest RangeLens audit (${memoText}) via SPL Memo (0 SOL transfer, standard network fee only).`,
        memoText,
        auditHash: digest,
      },
      { headers: ACTION_HEADERS }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Blink POST failed" },
      { status: 400, headers: ACTION_HEADERS }
    );
  }
}
