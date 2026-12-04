# RangeLens — Solana Concentrated-LP Risk Workbench & Wallet Execution Auditor

> **Built for Long Tail: A CoinGecko API Hackathon on Solana (Trading & Financial Markets Track)**  
> *Market and on-chain pool data powered by [CoinGecko API](https://www.coingecko.com/en/api). On-chain fee tiers, protocol cuts, and tick/bin spacing decoded live from Solana Mainnet RPC.*

RangeLens is an institutional-grade quantitative workbench for Solana liquidity providers and active traders. Most DeFi LP calculators overstate yield by **13%–16%** because they ignore on-chain protocol/fund fee cuts and assume competing LPs sit at full range. RangeLens fuses **CoinGecko Analyst API** historical pool OHLCV, cross-DEX megafilter, and wallet swap data with **live Solana Mainnet binary account decoding** (Orca Whirlpools, Raydium CLMM + `AmmConfig`, and Meteora DLMM) to expose true risk-adjusted net LP performance and hidden swap execution slippage.

---

## Key Capabilities & Screenshots

### 1. Concentrated-LP Risk Simulator (Exact CLMM Math + Solana On-Chain Fee Decoding)
Models exact Uniswap-v3 / CLMM initial token splits, hour-by-hour active range overlap, competing-LP concentration calibration, gross vs. protocol-deducted net fees, concentrated impermanent loss, and ±40% price-shock stress curves over real 7D/30D CoinGecko hourly OHLCV candles.

![RangeLens LP Risk Simulator](docs/screenshots/01-lp-simulator.png)

### 2. Cross-DEX Venue Comparator (Orca Whirlpool vs. Raydium CLMM vs. Meteora DLMM)
Runs the exact same deposit capital and `[P_min, P_max]` band side-by-side across matching Solana DEX venues. On live Dec 4, 2026 `SOL / USDC` data (`[$61.82 – $72.57]`), decoding Orca's **13% protocol fee cut** (`-$26.83`) reveals that Orca actually finished `-$5.39` vs. HODL (`Fee/IL 0.97x`), whereas **Meteora DLMM** (`95%` LP fee share, `15.0x` Vol/TVL) outperformed HODL by `+$49.37`.

![RangeLens Cross-DEX Comparator](docs/screenshots/02-cross-dex-comparator.png)

### 3. Wallet Execution-Quality & Hidden Slippage Auditor
Connect Phantom or enter any Solana Base58 wallet address to cross-reference real swap fills against timestamp-matched 5-minute CoinGecko pool OHLCV mid-prices—quantifying signed slippage (`bps`), hidden USD execution drag, toxic fills (`≥ 80 bps`), DEX venue breakdown, realized/unrealized PnL, and live on-chain SOL balance.

![RangeLens Wallet Slippage Auditor](docs/screenshots/03-wallet-slippage-audit.png)

### 4. Solana Actions (Blinks v2.2.1) & Live CoinGecko/RPC Telemetry Trace
Exposes standard `/actions.json` and `/api/actions/audit` endpoints that render live CoinGecko + Solana RPC risk audits as shareable Solana Blinks and serialize a **0-SOL SPL Memo attestation transaction** anchoring a SHA-256 report digest on-chain, alongside a real-time server-side API & RPC trace drawer.

![RangeLens Solana Blinks and Live Trace](docs/screenshots/04-blinks-and-trace.png)

---

## How CoinGecko API is Used

All CoinGecko calls run strictly server-side through Next.js Route Handlers (`/api/*`) with in-memory TTL caching so `COINGECKO_API_KEY` is never exposed to client bundles:

| CoinGecko Analyst Endpoint | Role in RangeLens |
| --- | --- |
| `GET /onchain/pools/megafilter` | Discovers top Solana `raydium-clmm`, `orca`, and `meteora` pools sorted by 24h USD volume with spoofed-TVL sanity filtering |
| `GET /onchain/networks/solana/pools/{address}` | Hydrates live pool spot price, TVL, 1h/6h/24h volume, unique traders, and base/quote token metadata |
| `GET /onchain/networks/solana/pools/{address}/ohlcv/hour` | Supplies 7-day (`168h`) and 30-day (`720h`) chronological candles for exact hour-by-hour CLMM fee & IL backtesting |
| `GET /onchain/networks/solana/pools/{address}/ohlcv/minute` | Supplies 5-minute pool mid-price benchmarks (`(H+L+C)/3`) for wallet execution slippage auditing |
| `GET /onchain/networks/solana/pools/{address}/trades` | Identifies live active Solana traders for one-click execution-quality inspection |
| `GET /onchain/networks/solana/wallets/{address}/trades` | Retrieves per-swap execution prices, DEX venue, side, volume, anomaly flags, and tx signatures |
| `GET /onchain/wallets/{address}/pnl?networks=solana` | Displays realized and unrealized Solana USD PnL alongside execution drag |

**Data Attribution**: CoinGecko API is credited in the header, footer, chart footnotes, and Solana Blink descriptions in accordance with the CoinGecko API Attribution Guide.

---

## How Solana is Used

1. **Direct Solana Mainnet Binary Account Decoding (`src/lib/solana-decoder.ts`)**: Because pool aggregators do not always expose protocol fee splits or tick/bin spacings, RangeLens queries `getMultipleAccounts` on Solana Mainnet RPC and decodes raw base64 account bytes directly:
   - **Orca Whirlpool** (`whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc`): decodes `tickSpacing` (offset `41`), `feeRate` (offset `45`), and `protocolFeeRate` (offset `47`, e.g., `13%` protocol cut).
   - **Raydium CLMM** (`CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK`): decodes `ammConfig` PDA pubkey (offset `9..41`) and fetches `AmmConfig` on-chain to extract `protocolFeeRate` (`12%`), `tradeFeeRate`, `tickSpacing`, and `fundFeeRate` (`4%`).
   - **Meteora DLMM** (`LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo`): decodes `baseFactor` (offset `8`), protocol share (offset `20`), and `binStep` (offset `80`).
2. **Phantom Wallet Integration & Live RPC Balance**: Traders connect Phantom (`window.solana`) to audit their own swaps and inspect live on-chain SOL balance and current Solana Slot via `getBalance`.
3. **Solana Actions / Blinks Spec v2.2.1 (`/actions.json` & `/api/actions/audit`)**: Returns Blink metadata with `X-Action-Version: 2.2.1` and `X-Blockchain-Ids: solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp`, and builds a serialized **SPL Memo (`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`)** transaction with live Mainnet blockhash anchoring a SHA-256 risk audit digest on-chain.

---

## Local Setup & Verification

```bash
# 1. Clone and install
git clone https://github.com/ztc3660507/rangelens-solana.git
cd rangelens-solana
npm install

# 2. Configure environment (copy .env.example -> .env; never commit .env!)
cp .env.example .env
# Set COINGECKO_API_KEY=<your_coingecko_analyst_or_pro_key>
# Note: If COINGECKO_API_KEY is omitted, RangeLens gracefully boots in labeled
# "Snapshot Replay" mode using a captured real Dec 4, 2026 CoinGecko + Solana RPC snapshot.

# 3. Run mathematical & binary decoder unit tests (12/12 Vitest)
npm test

# 4. Run development server (or production build)
npm run dev
# Open http://localhost:3040
```

### Environment Variables (`.env.example`)
```dotenv
COINGECKO_API_KEY=your_coingecko_pro_api_key_here
SOLANA_RPC_URL=https://api.mainnet-beta.solana.com
```

---

## Mathematical Verification

Run `npm test` to verify all 12 unit tests in `src/lib/__tests__/rangelens.test.ts`:
- Exact CLMM initial capital conservation & boundary single-sided splits
- Closed-form impermanent loss invariant (`IL <= 0` for all price shocks, `IL == 0` at `P_0`)
- Exact candle `[low, high]` overlap integration & zero-fee out-of-range behavior
- Orca (`13%`), Raydium (`12% + 4%`), and Meteora (`5%`) binary account byte decoders
- Signed wallet slippage basis-point math and toxic fill classification

---

## License

MIT © 2026 RangeLens Contributors. Market data by [CoinGecko API](https://www.coingecko.com/en/api).
