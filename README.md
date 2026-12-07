# Tail Notes — Grounded Research Agent on the Solana Long Tail

Built for the **Long Tail: AI Agents with CoinGecko Data** track (Superteam Earn × CoinGecko API).

**Tail Notes** is an autonomous, citation-backed Solana research & due-diligence agent. Every numeric figure in a memo is registered in an **Evidence Ledger** (API endpoint / Solana RPC method + timestamp) and rendered as an interactive *figure chip* (`¹`, `²`, `³`)—hover or click any number to inspect its exact source.

---

## Features
- **4 Autonomous Research Modes:**
  - `01 Due diligence`: Market snapshot, 30-day volatility & drawdown, dilution, Solana DEX liquidity, and on-chain mint/freeze/holder security.
  - `02 Why did it move?`: Compares 24h performance against Solana long-tail peers, volume turnover, and pool activity.
  - `03 Head to head`: Side-by-side comparison table and 30-day charts with every cell sourced.
  - `04 New-pool scout`: Screens freshly created Solana DEX pools against 6 quantitative risk rules.
- **Solana Wallet Audit & Phantom Connect:** Read-only Phantom wallet connection or direct Solana address input to audit native `SOL` balance, recent transactions, and SPL / Token-2022 accounts.
- **Jupiter Live Swap Quote & Devnet Audit Anchor:** Fetches live `1 SOL → token` swap quotes via Jupiter Aggregator and lets users anchor a SHA-256 audit proof on **Solana Devnet** via the Solana Memo Program.
- **Grounded AI Synthesis (`/api/llm`):** Uses **Gemini 3.5 Flash Lite** constrained strictly to the verified Evidence Ledger (with per-IP rate limiting and automatic deterministic grounded fallback if no `GEMINI_API_KEY` is set).
- **Live Solana Long-Tail Tape:** 24 Solana-ecosystem tokens with 7-day sparklines and live prices.

---

## How CoinGecko API is Used
Tail Notes uses CoinGecko's market and on-chain endpoints across `/api/markets`, `/api/coin/[id]`, `/api/search`, and `/api/pools`:
- `/coins/markets?vs_currency=usd&category=solana-ecosystem` (live Solana long-tail tape & peer median)
- `/coins/{id}` & `/coins/{id}/market_chart?days=30` (spot price, market cap, FDV, supply, 30-day chart)
- `/search` (resolving ticker/name queries)
- `/onchain/networks/solana/new_pools` & `/onchain/networks/solana/tokens/{mint}/pools` (live Solana DEX pools & liquidity)

CoinGecko attribution (`Live · CoinGecko` and `Data provided by CoinGecko API`) is displayed in the header, footer, and Evidence Ledger.

---

## How Solana is Used
Tail Notes connects directly to **Solana Mainnet-Beta** via `@solana/web3.js` (`/api/solana` & `lib/solana.ts`):
- **SPL Token Mint Security (`getParsedAccountInfo`, `getTokenLargestAccounts`):** Audits on-chain `mintAuthority` (renounced vs. active), `freezeAuthority`, total supply, and top-10 holder concentration.
- **Wallet Inspection (`getBalance`, `getParsedTokenAccountsByOwner`, `getSignaturesForAddress`):** Reads native SOL balance, SPL & Token-2022 holdings, and recent transaction counts.
- **Phantom Wallet & Devnet Audit Anchor:** One-click read-only `Connect Phantom` button in the header, plus `Anchor Audit (Devnet)` to sign and record a SHA-256 memo hash on Solana Devnet via the Solana Memo Program (`MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr`).
- **Jupiter Aggregator Quote (`/api/jupiter`):** Live `1 SOL → token` swap quote and price impact check.

---

## Quickstart & Local Setup

```bash
git clone https://github.com/varayayyi/tail-notes-solana-agent.git
cd tail-notes-solana-agent
npm install
cp .env.example .env.local   # optional: add COINGECKO_API_KEY and GEMINI_API_KEY (never commit .env.local)
npm run dev                  # opens at http://localhost:3001
```

Demo deep-link: `http://localhost:3001/?ask=Compare%20JUP%20vs%20RAY`

---

## Built Since December 1, 2026
All core agent, CoinGecko, Solana RPC, Jupiter, and Devnet Memo features in this repository were built and committed starting December 2026 for the **Long Tail Hackathon on Solana**.

---

## Screenshots

### 1. Grounded Due-Diligence Memo (Gemini + Solana RPC + Jupiter Quote)
![Due Diligence Memo](docs/screenshot-1-memo.png)

### 2. Solana Wallet Audit (Phantom / RPC + CoinGecko Valuation)
![Solana Wallet Audit](docs/screenshot-2-wallet.png)

### 3. Solana DEX Pool Scout (6 Quantitative Risk Rules)
![Pool Scout](docs/screenshot-3-pools.png)
