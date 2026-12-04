import type { DecodedOnchainPoolState, DexVenue } from "./types";

export const ORCA_WHIRLPOOL_PROGRAM = "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc";
export const RAYDIUM_CLMM_PROGRAM = "CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK";
export const METEORA_DLMM_PROGRAM = "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo";

const BASE58_ALPHABET =
  "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export function encodeBase58(bytes: Uint8Array): string {
  if (bytes.length === 0) return "";
  let x = 0n;
  for (const b of bytes) {
    x = (x << 8n) + BigInt(b);
  }
  const chars: string[] = [];
  while (x > 0n) {
    const rem = Number(x % 58n);
    chars.push(BASE58_ALPHABET[rem]);
    x = x / 58n;
  }
  for (const b of bytes) {
    if (b === 0) chars.push("1");
    else break;
  }
  return chars.reverse().join("");
}

export function decodeBase64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== "undefined") {
    return new Uint8Array(Buffer.from(b64, "base64"));
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function readU16LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readU32LE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

/**
 * Pure binary decoder for Orca Whirlpool account state (653 bytes).
 * Layout: 8-byte Anchor discriminator + 32-byte whirlpoolsConfig + 1-byte bump
 * + u16 tickSpacing (offset 41) + [u8;2] tickSpacingSeed + u16 feeRate (offset 45, /1e6)
 * + u16 protocolFeeRate (offset 47, /1e4 of feeRate).
 */
export function decodeOrcaWhirlpoolBytes(raw: Uint8Array): {
  tickSpacing: number;
  grossFeeRate: number;
  protocolFeeShare: number;
} {
  if (raw.length < 50) throw new Error("Invalid Orca Whirlpool account length");
  const tickSpacing = readU16LE(raw, 41);
  const feeRateRaw = readU16LE(raw, 45);
  const protocolFeeRaw = readU16LE(raw, 47);
  return {
    tickSpacing,
    grossFeeRate: feeRateRaw / 1_000_000,
    protocolFeeShare: protocolFeeRaw / 10_000,
  };
}

/**
 * Pure binary decoder for Meteora DLMM LbPair account state (904 bytes).
 * Layout: 8-byte discriminator + StaticParameters (baseFactor u16 at offset 8)
 * + binStep u16 at offset 80. Base fee = (baseFactor * binStep) / 1e8.
 */
export function decodeMeteoraDlmmBytes(raw: Uint8Array): {
  baseFactor: number;
  binStep: number;
  grossFeeRate: number;
  protocolFeeShare: number;
} {
  if (raw.length < 84) throw new Error("Invalid Meteora DLMM account length");
  const baseFactor = readU16LE(raw, 8);
  const binStep = readU16LE(raw, 80);
  // Protocol share stored at StaticParameters offset 18 (u16 / 10_000) in DLMM StaticParameters
  const protocolShareRaw = readU16LE(raw, 20);
  const protocolFeeShare =
    protocolShareRaw <= 5000 ? protocolShareRaw / 10_000 : 0.05;
  return {
    baseFactor,
    binStep,
    grossFeeRate: (baseFactor * binStep) / 100_000_000,
    protocolFeeShare,
  };
}

/**
 * Pure binary decoder for Raydium CLMM PoolState (1544 bytes) & AmmConfig PDA.
 * PoolState: 8-byte disc + 1-byte bump + 32-byte ammConfig pubkey (offset 9..41), tickSpacing u16 at 235.
 * AmmConfig: 8-byte disc + 1-byte bump + 2-byte index + 32-byte owner + u32 protocolFeeRate (43)
 * + u32 tradeFeeRate (47) + u16 tickSpacing (51) + u32 fundFeeRate (53).
 */
export function decodeRaydiumPoolMeta(raw: Uint8Array): {
  ammConfigAddress: string;
  tickSpacing: number;
} {
  if (raw.length < 240) throw new Error("Invalid Raydium CLMM PoolState length");
  const ammConfigAddress = encodeBase58(raw.slice(9, 41));
  const tickSpacing = readU16LE(raw, 235);
  return { ammConfigAddress, tickSpacing };
}

export function decodeRaydiumAmmConfigBytes(raw: Uint8Array): {
  grossFeeRate: number;
  protocolFeeShare: number;
  fundFeeShare: number;
  tickSpacing: number;
} {
  if (raw.length < 58) throw new Error("Invalid Raydium AmmConfig length");
  const protocolFeeRaw = readU32LE(raw, 43);
  const tradeFeeRaw = readU32LE(raw, 47);
  const tickSpacing = readU16LE(raw, 51);
  const fundFeeRaw = readU32LE(raw, 53);
  return {
    grossFeeRate: tradeFeeRaw / 1_000_000,
    protocolFeeShare: protocolFeeRaw / 1_000_000,
    fundFeeShare: fundFeeRaw / 1_000_000,
    tickSpacing,
  };
}

export function defaultOnchainFallback(
  dexVenue: DexVenue,
  slot = 0
): DecodedOnchainPoolState {
  if (dexVenue === "orca") {
    return {
      verified: false,
      slot,
      programId: ORCA_WHIRLPOOL_PROGRAM,
      protocolLabel: "Orca Whirlpool",
      accountLength: 653,
      lamports: 0,
      grossFeeRate: 0.0004,
      protocolFeeShare: 0.13,
      fundFeeShare: 0,
      netLpFeeShare: 0.87,
      tickSpacing: 4,
      feeSource: "dex-default",
    };
  }
  if (dexVenue === "raydium-clmm") {
    return {
      verified: false,
      slot,
      programId: RAYDIUM_CLMM_PROGRAM,
      protocolLabel: "Raydium CLMM",
      accountLength: 1544,
      lamports: 0,
      grossFeeRate: 0.0004,
      protocolFeeShare: 0.12,
      fundFeeShare: 0.04,
      netLpFeeShare: 0.84,
      tickSpacing: 1,
      feeSource: "dex-default",
    };
  }
  if (dexVenue === "meteora") {
    return {
      verified: false,
      slot,
      programId: METEORA_DLMM_PROGRAM,
      protocolLabel: "Meteora DLMM",
      accountLength: 904,
      lamports: 0,
      grossFeeRate: 0.0004,
      protocolFeeShare: 0.05,
      fundFeeShare: 0,
      netLpFeeShare: 0.95,
      binStep: 4,
      feeSource: "dex-default",
    };
  }
  return {
    verified: false,
    slot,
    programId: "unknown",
    protocolLabel: "Solana AMM",
    accountLength: 0,
    lamports: 0,
    grossFeeRate: 0.0025,
    protocolFeeShare: 0.12,
    fundFeeShare: 0,
    netLpFeeShare: 0.88,
    feeSource: "dex-default",
  };
}

async function solanaRpc<T>(
  rpcUrl: string,
  method: string,
  params: unknown[]
): Promise<T> {
  const res = await fetch(rpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`Solana RPC HTTP ${res.status}`);
  const json = (await res.json()) as { result?: T; error?: { message: string } };
  if (json.error) throw new Error(json.error.message);
  return json.result as T;
}

interface RpcAccountValue {
  owner: string;
  lamports: number;
  data: [string, string];
}

/**
 * Batch-decodes real Solana Mainnet pool accounts (Orca Whirlpool, Raydium CLMM + AmmConfig,
 * Meteora DLMM) in 1–2 RPC calls to extract true on-chain fee rates and protocol takes.
 */
export async function decodeSolanaPoolsOnchain(
  addresses: string[],
  rpcUrl = process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com"
): Promise<{ slot: number; decoded: Record<string, DecodedOnchainPoolState> }> {
  const unique = Array.from(new Set(addresses.filter(Boolean)));
  if (!unique.length) return { slot: 0, decoded: {} };

  const resp = await solanaRpc<{
    context: { slot: number };
    value: Array<RpcAccountValue | null>;
  }>(rpcUrl, "getMultipleAccounts", [unique, { encoding: "base64" }]);

  const slot = resp.context?.slot ?? 0;
  const decoded: Record<string, DecodedOnchainPoolState> = {};
  const raydiumConfigsNeeded: Array<{
    poolAddr: string;
    ammConfigAddr: string;
    tickSpacing: number;
    lamports: number;
    accountLength: number;
  }> = [];

  unique.forEach((addr, idx) => {
    const acc = resp.value[idx];
    if (!acc || !acc.data?.[0]) return;
    const raw = decodeBase64ToBytes(acc.data[0]);

    try {
      if (acc.owner === ORCA_WHIRLPOOL_PROGRAM && raw.length >= 50) {
        const d = decodeOrcaWhirlpoolBytes(raw);
        decoded[addr] = {
          verified: true,
          slot,
          programId: acc.owner,
          protocolLabel: "Orca Whirlpool",
          accountLength: raw.length,
          lamports: acc.lamports,
          grossFeeRate: d.grossFeeRate,
          protocolFeeShare: d.protocolFeeShare,
          fundFeeShare: 0,
          netLpFeeShare: Math.max(0, 1 - d.protocolFeeShare),
          tickSpacing: d.tickSpacing,
          feeSource: "solana-mainnet-rpc",
        };
      } else if (acc.owner === RAYDIUM_CLMM_PROGRAM && raw.length >= 240) {
        const meta = decodeRaydiumPoolMeta(raw);
        raydiumConfigsNeeded.push({
          poolAddr: addr,
          ammConfigAddr: meta.ammConfigAddress,
          tickSpacing: meta.tickSpacing,
          lamports: acc.lamports,
          accountLength: raw.length,
        });
      } else if (acc.owner === METEORA_DLMM_PROGRAM && raw.length >= 84) {
        const d = decodeMeteoraDlmmBytes(raw);
        decoded[addr] = {
          verified: true,
          slot,
          programId: acc.owner,
          protocolLabel: "Meteora DLMM",
          accountLength: raw.length,
          lamports: acc.lamports,
          grossFeeRate: d.grossFeeRate,
          protocolFeeShare: d.protocolFeeShare,
          fundFeeShare: 0,
          netLpFeeShare: Math.max(0, 1 - d.protocolFeeShare),
          binStep: d.binStep,
          feeSource: "solana-mainnet-rpc",
        };
      } else {
        decoded[addr] = {
          verified: true,
          slot,
          programId: acc.owner,
          protocolLabel: "Solana AMM",
          accountLength: raw.length,
          lamports: acc.lamports,
          grossFeeRate: 0.0025,
          protocolFeeShare: 0.12,
          fundFeeShare: 0,
          netLpFeeShare: 0.88,
          feeSource: "dex-default",
        };
      }
    } catch {
      // Keep graceful fallback
    }
  });

  if (raydiumConfigsNeeded.length > 0) {
    const cfgAddrs = Array.from(
      new Set(raydiumConfigsNeeded.map((r) => r.ammConfigAddr))
    );
    try {
      const cfgResp = await solanaRpc<{
        context: { slot: number };
        value: Array<RpcAccountValue | null>;
      }>(rpcUrl, "getMultipleAccounts", [cfgAddrs, { encoding: "base64" }]);

      const cfgMap = new Map<string, ReturnType<typeof decodeRaydiumAmmConfigBytes>>();
      cfgAddrs.forEach((cAddr, idx) => {
        const cAcc = cfgResp.value[idx];
        if (!cAcc?.data?.[0]) return;
        try {
          cfgMap.set(cAddr, decodeRaydiumAmmConfigBytes(decodeBase64ToBytes(cAcc.data[0])));
        } catch {
          // ignore malformed config
        }
      });

      for (const item of raydiumConfigsNeeded) {
        const cfg = cfgMap.get(item.ammConfigAddr);
        if (cfg) {
          decoded[item.poolAddr] = {
            verified: true,
            slot,
            programId: RAYDIUM_CLMM_PROGRAM,
            protocolLabel: "Raydium CLMM",
            accountLength: item.accountLength,
            lamports: item.lamports,
            grossFeeRate: cfg.grossFeeRate,
            protocolFeeShare: cfg.protocolFeeShare,
            fundFeeShare: cfg.fundFeeShare,
            netLpFeeShare: Math.max(0, 1 - cfg.protocolFeeShare - cfg.fundFeeShare),
            tickSpacing: cfg.tickSpacing,
            ammConfigAddress: item.ammConfigAddr,
            feeSource: "solana-mainnet-rpc",
          };
        }
      }
    } catch {
      // Fallback if secondary config fetch fails
    }
  }

  return { slot, decoded };
}

export async function fetchSolanaWalletBalance(
  walletAddress: string,
  rpcUrl = process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com"
): Promise<{ solBalance: number; slot: number } | null> {
  try {
    const res = await solanaRpc<{ context: { slot: number }; value: number }>(
      rpcUrl,
      "getBalance",
      [walletAddress]
    );
    return {
      solBalance: (res.value ?? 0) / 1_000_000_000,
      slot: res.context?.slot ?? 0,
    };
  } catch {
    return null;
  }
}
