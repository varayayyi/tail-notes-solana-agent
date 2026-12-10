# Tail Notes — Grounded Research Agent on the Solana Long Tail

Built for the **Long Tail: AI Agents with CoinGecko Data** track (Superteam Earn × CoinGecko API).

- **Live Demo:** https://tail-notes-solana-agent.vercel.app
- **Demo Video (≤ 3 min):** `<Add YouTube / Loom / X link>`
- **Repository:** https://github.com/varayayyi/tail-notes-solana-agent

**Tail Notes** is a citation-backed Solana research & due-diligence agent. Every numeric figure in a memo is registered in an **Evidence Ledger** (API endpoint / Solana RPC method + timestamp) and rendered as an interactive *figure chip* (`¹`, `²`, `³`). Gemini AI synthesis sentences are verified against the Evidence Ledger before display—sentences with unverified numbers are dropped rather than fabricated.

---

## Features
- **4 Core Research Workflows:**
  - `01 Due diligence`: Market snapshot, 30-day volatility & drawdown, dilution, Solana DEX liquidity, on-chain mint/freeze/holder security, and Jupiter 1 SOL swap quote.
  - `02 Why did it move?`: Compares 24h performance against Solana long-tail peers, volume turnover, and pool activity.
  - `03 Head to head`: Side-by-side comparison table and 30-day charts with every cell sourced.
  - `04 Graduated-pool scout (2–48h)` & `New-pool scout`: Screens trending/graduated (2–48h, ≥$25K liq) or freshly created Solana DEX pools against on-chain mint/freeze authority, top-10 holder concentration, and liquidity/activity rules (`pass` / `wait` / `fail`, ranked by risk).
- **Autonomous Daily Brief (`/api/cron/brief` & `Daily brief` tab):** Scheduled once daily around **06:00 WIB (23:00 UTC)** via Vercel Cron (protected by `CRON_SECRET`) to screen Solana pools on-chain and store `brief:latest` + `brief:history` when Upstash Redis is configured on the deployment. *(Vercel Hobby cron runs 1×/day with approximate timing.)*
- **Direct SPL Mint, Program & Wallet Audits:** Paste any SPL token mint (even unlisted on CoinGecko) for direct on-chain security + DEX pool + Jupiter quote inspection, automatically detects executable Solana program accounts (`executable=true`), or optionally click **Connect Wallet** (`@solana/wallet-adapter-react`: Phantom, Solflare + Wallet Standard auto-detection) for USD-enriched wallet holdings. All research & **Try demo** work without connecting a wallet.
- **Devnet Audit Anchor & Verification:** Computes a deterministic canonical SHA-256 hash of the Evidence Ledger, verdict, kind, and title (excluding AI-synthesized prose), records it on **Solana Devnet** via the Solana Memo Program, and lets anyone click **Verify Anchor** / **Verify sig** to check the on-chain hash against the current memo, or click **Export JSON** to download the exact canonical string (`sha256sum <file>` matches the `sha256=` value in the Devnet memo transaction).
- **Grounded AI Synthesis (`/api/llm`):** Uses **Gemini 3.5 Flash Lite** with post-generation verification of numbers, units, multipliers, direction, authority status, label-metric matching, and multilingual (EN/ID) advice/risk-claim keywords against the cited `[E#]` ledger entry (`lib/grounding.ts`). Other qualitative prose without numbers or tracked keywords is not semantically verified.

---

## How CoinGecko API is Used
Tail Notes uses CoinGecko's market and on-chain endpoints across `/api/markets`, `/api/coin/[id]`, `/api/search`, `/api/pools`, and `/api/solana`:
- `/coins/markets?vs_currency=usd&category=solana-ecosystem` (live Solana token tape & peer median)
- `/coins/{id}` & `/coins/{id}/market_chart?days=30` (spot price, market cap, FDV, supply, 30-day chart)
- `/search` (resolving ticker/name queries)
- `/onchain/networks/solana/new_pools`, `/trending_pools`, and `/tokens/{mint}/pools` (live Solana DEX pools & liquidity)
- `/simple/price`, `/simple/token_price/solana`, and `/coins/solana/contract/{mint}` (live USD valuation & symbols for wallet audits)

CoinGecko attribution (**Powered by CoinGecko**) is displayed in the header, memo footer, and Evidence Ledger.

---

## How Solana is Used
Tail Notes connects directly to **Solana Mainnet-Beta** and **Solana Devnet** via `@solana/web3.js`:
- **SPL Token Mint Security (`getParsedAccountInfo`, `getTokenLargestAccounts`):** Audits on-chain `mintAuthority`, `freezeAuthority`, Token-2022 program & risky extensions (`transferFee`, `permanentDelegate`, `nonTransferable`, `mintClose`, `transferHook`, `defaultAccountState`), total supply, and top-10 holder concentration (excluding known burn addresses; LP vaults and program-owned accounts are still included).
- **Wallet Inspection (`getBalance`, `getParsedTokenAccountsByOwner`, `getSignaturesForAddress`):** Reads native SOL balance, SPL & Token-2022 holdings, and recent transaction counts.
- **Jupiter Aggregator Quote (`/api/jupiter`):** Live `1 SOL → token` swap quote, price impact check, and reverse `token → SOL` round-trip quote (`sellOutSol` / `roundTripLossPct`) to check live sellability and spread (reflects current quote state, not a guarantee against future token changes).
- **Solana Wallet Adapter & Devnet Audit Anchor (`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`):** Optional `Connect Wallet` via `@solana/wallet-adapter-react` (Phantom, Solflare, Backpack, + Wallet Standard) plus `Anchor Audit (Devnet)` and `Verify Anchor` using full 64-hex canonical SHA-256 of the Evidence Ledger.

---

## Environment Variables & Local Setup

| Variable | Required | Behavior if Omitted |
| --- | --- | --- |
| `COINGECKO_API_KEY` | Optional | Uses public CoinGecko endpoints (lower rate limit; memos refuse `SAMPLE` fallback if rate-limited) |
| `COINGECKO_API_PLAN` | Optional | Defaults to `demo` (`api.coingecko.com`); set `pro` for Analyst/Pro (`pro-api.coingecko.com`) |
| `GEMINI_API_KEY` | Optional | Disables AI synthesis & free-form Q&A; structured deterministic memos still work |
| `SOLANA_RPC_URL` | Optional | Defaults to `https://api.mainnet-beta.solana.com` |
| `UPSTASH_REDIS_REST_URL` | Optional | Enables persistent `/api/llm` rate limiting across serverless instances; without Upstash, rate limiting is per-instance in-memory |
| `UPSTASH_REDIS_REST_TOKEN` | Optional | Auth token paired with `UPSTASH_REDIS_REST_URL` |

```bash
git clone https://github.com/varayayyi/tail-notes-solana-agent.git
cd tail-notes-solana-agent
npm install
cp .env.example .env.local   # add keys above (never commit .env.local)
npm test                     # runs 14 unit tests (grounding, canonical SHA-256, screenPool)
npm run dev                  # opens at http://localhost:3001
```

Demo deep-link: `http://localhost:3001/?ask=Compare%20JUP%20vs%20RAY`

---

## Built Since December 1, 2026
All code, integrations, and features in this repository were built for the **Long Tail Hackathon on Solana** starting December 2026 (initial repository commit `90a47d0` on **2026-12-07**, followed by grounding, Solana RPC, Jupiter, Devnet Anchor/Verify, and security commits).

---

## Screenshots

### 1. Grounded Due-Diligence Memo (POPCAT + Evidence Ledger + Chips)
![Due Diligence Memo](docs/screenshot-1-memo.png)

### 2. Solana Wallet Audit (CoinGecko USD Valuation)
![Solana Wallet Audit](docs/screenshot-2-wallet.png)

### 3. New-Pool Scout (Sorted by Pool Age + Risk Rules)
![Pool Scout](docs/screenshot-3-pools.png)
