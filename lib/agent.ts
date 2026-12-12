import type { Block, Coin, CoinDetail, DataSource, Envelope, Flag, LedgerEntry, Memo, Pool, PoolVerdict, Seg, Step } from "./types";
import type { MintAudit, ProgramAudit, WalletAudit } from "./solana";
import { verifyGroundedText } from "./grounding";
import { screenPool, type MintScreenInput } from "./screen";
import { compact, pct, shortAddr, timeAgo, usd } from "./format";

/** Grounded Solana & CoinGecko AI research agent. Fetches live CoinGecko market/pool data,
 *  Solana Mainnet-Beta RPC state, and Jupiter quotes, registering every figure in an Evidence Ledger
 *  before synthesizing a citation-checked summary via Gemini 3.5 Flash Lite. */

type Ctx = { universe: Coin[]; onStep: (s: Step) => void };

const STOP = new Set(("a an the and or of for on in to is are was were be do does did why what how who which when it its this that these those token coin tokens coins " +
  "solana sol long tail longtail due diligence due-diligence head-to-head new-pool dd memo write give me show tell about check analyse analyze research compare versus vs move moved moving pump pumped dump dumped drop dropped " +
  "price market cap new pool pools scout screen fresh latest today now week risk safe good bad buy sell should can could please run explain wallet audit address mint").split(" "));

class Ledger {
  entries: LedgerEntry[] = [];
  n = 0;
  add(label: string, display: string, endpoint: string, fetchedAt: string, source: DataSource, url?: string): { ref: string } {
    const id = "E" + ++this.n;
    this.entries.push({ id, label, display, endpoint, fetchedAt, source, url });
    return { ref: id };
  }
}

async function getJSON<T>(url: string): Promise<{ json: T | null; ms: number; status: number }> {
  const t = performance.now();
  try {
    const r = await fetch(url, { cache: "no-store" });
    const json = r.ok ? ((await r.json()) as T) : null;
    return { json, ms: Math.round(performance.now() - t), status: r.status };
  } catch {
    return { json: null, ms: Math.round(performance.now() - t), status: 0 };
  }
}

function tick<T>(ctx: Ctx, id: string, label: string, endpoint: string | undefined, fn: () => Promise<{ v: T; ok?: boolean; detail?: string }>): Promise<T> {
  ctx.onStep({ id, label, endpoint, status: "run" });
  const t = performance.now();
  return fn().then(({ v, ok = true, detail }) => {
    ctx.onStep({ id, label, endpoint, status: ok ? "ok" : "fail", ms: Math.round(performance.now() - t), detail });
    return v;
  });
}

function resolveCoins(q: string, universe: Coin[]): Coin[] {
  const words = q.toLowerCase().split(/[^a-z0-9$-]+/).map((w) => w.replace(/^\$/, "")).filter(Boolean);
  const found: Coin[] = [];
  for (const w of words) {
    if (w.length < 2) continue;
    const c = universe.find((u) => u.symbol.toLowerCase() === w || u.id === w || u.name.toLowerCase() === w || u.name.toLowerCase().split(" ")[0] === w);
    if (c && !found.includes(c)) found.push(c);
  }
  return found;
}
function candidateWords(q: string): string[] {
  return q.toLowerCase().split(/[^a-z0-9]+/).map((w) => w.replace(/^\$/, "")).filter((w) => w.length >= 2 && !STOP.has(w));
}

const sd = (a: number[]) => {
  const m = a.reduce((x, y) => x + y, 0) / a.length;
  return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length);
};
function chartStats(chart: [number, number][]) {
  const p = chart.map((c) => c[1]).filter((v) => v > 0);
  if (p.length < 5) return null;
  const rets = p.slice(1).map((v, i) => Math.log(v / p[i]) * 100);
  return { chg30: (p[p.length - 1] / p[0] - 1) * 100, vol: sd(rets), lo: Math.min(...p), hi: Math.max(...p) };
}

type JupQuote = {
  inSol: number;
  outUi: number;
  priceImpactPct: number;
  route: string;
  sellOutSol?: number | null;
  roundTripLossPct?: number | null;
  sellable?: boolean;
};

async function fetchJupiterQuote(ctx: Ctx, mint: string, decimals: number, symbol: string): Promise<Envelope<JupQuote> | null> {
  return tick(ctx, "jup-" + mint.slice(0, 6), `Checking live 1 SOL → ${symbol} quote on Jupiter`, "Jupiter Quote API", async () => {
    const { json } = await getJSON<Envelope<JupQuote>>(`/api/jupiter?mint=${encodeURIComponent(mint)}&decimals=${decimals}`);
    return { v: json, ok: !!json, detail: json ? `${json.data.route}` : "no route — skipped" };
  });
}

async function fetchSolanaAudit(ctx: Ctx, address: string, label: string): Promise<Envelope<MintAudit | WalletAudit | ProgramAudit> | null> {
  return tick(ctx, "sol-" + address.slice(0, 8), label, `Solana RPC · ${shortAddr(address)}`, async () => {
    const { json } = await getJSON<Envelope<MintAudit | WalletAudit | ProgramAudit>>(`/api/solana?address=${encodeURIComponent(address)}`);
    return { v: json, ok: !!json, detail: json?.data?.kind === "mint" ? "mint security" : json?.data?.kind === "program" ? "program account" : json?.data?.kind === "wallet" ? "wallet on-chain" : "rpc unavailable" };
  });
}

function buildProgramMemo(solEnv: Envelope<ProgramAudit>): Memo {
  const L = new Ledger();
  const p = solEnv.data;
  const eSol = L.add("Program account rent SOL", `${p.solBalance.toFixed(4)} SOL`, `${solEnv.endpoint} · getParsedAccountInfo`, solEnv.fetchedAt, "live", `https://solscan.io/account/${p.address}`);
  return {
    id: crypto.randomUUID(),
    kind: "dd",
    title: `Program account ${shortAddr(p.address)} — executable`,
    subtitle: `Owner ${shortAddr(p.owner)} · Solana Program`,
    verdict: { label: "Program account", tone: "neutral" },
    blocks: [
      {
        kind: "p",
        heading: "Executable Solana program",
        segs: [`Address ${shortAddr(p.address)} is an executable on-chain Solana program (owner ${shortAddr(p.owner)}), not a user wallet. Its program account holds `, eSol, ` for rent.`],
      },
    ],
    flags: [{ level: "info", text: ["Executable account detected via Solana RPC (executable=true) — omitted wallet portfolio table."] }],
    ledger: L.entries,
    charts: {},
    sources: ["live"],
  };
}

function applyToken2022Checks(m: MintAudit, flags: Flag[]): number {
  if (m.tokenProgram !== "spl-token-2022" || m.extensions.length === 0) return 0;
  const extList = m.extensions.join(", ");
  const risky = m.extensions.some((e) =>
    /transferFee|permanentDelegate|nonTransferable|mintClose|transferHook|defaultAccountState/i.test(e)
  );
  flags.push({ level: risky ? "high" : "info", text: [`Token-2022 extensions detected: ${extList}.`] });
  return risky ? 12 : 0;
}

function buildMintOnlyMemo(solMintEnv: Envelope<MintAudit>, pe: Envelope<Pool[]> | null, jupEnv: Envelope<JupQuote> | null): Memo {
  const L = new Ledger();
  const m = solMintEnv.data;
  const at = solMintEnv.fetchedAt;
  const ep = solMintEnv.endpoint;

  const eSupply = L.add("On-chain total supply", m.supply.toLocaleString("en-US", { maximumFractionDigits: 2 }), `${ep} · supply`, at, "live", `https://solscan.io/token/${m.mint}`);
  const mintAuth = L.add("Mint authority", m.mintAuthority ? "ACTIVE" : "RENOUNCED", `${ep} · mintAuthority`, at, "live", `https://solscan.io/token/${m.mint}`);
  const freezeAuth = L.add("Freeze authority", m.freezeAuthority ? "ACTIVE" : "DISABLED", `${ep} · freezeAuthority`, at, "live", `https://solscan.io/token/${m.mint}`);
  const holderEp = m.holdersSource === "coingecko-pro"
    ? `/onchain/networks/solana/tokens/${m.mint}/top_holders`
    : `${ep} · getTokenLargestAccounts`;
  const top10 = m.top10HolderPct !== null ? L.add("Top-10 holder share (excl. LP/burn)", `${m.top10HolderPct.toFixed(1)}%`, holderEp, at, "live", `https://solscan.io/token/${m.mint}`) : null;
  if (m.top10RawPct != null && m.top10HolderPct != null && Math.abs(m.top10RawPct - m.top10HolderPct) >= 0.1) {
    L.add("Top-10 raw (incl. LP/burn)", `${m.top10RawPct.toFixed(1)}%`, `${holderEp} · raw`, at, "live");
  }
  if (m.excludedHolders && m.excludedHolders.length > 0) {
    const exclPct = m.excludedHolders.reduce((a, x) => a + x.pct, 0);
    L.add("Excluded LP/pool/burn accounts", `${m.excludedHolders.length} (${exclPct.toFixed(1)}%)`, `${holderEp} · excluded`, at, "live");
  }

  const flags: Flag[] = [];
  let score = 70;
  if (m.mintAuthority) { flags.push({ level: "high", text: ["On-chain mint authority is ", mintAuth, " — supply can be inflated."] }); score -= 22; }
  else flags.push({ level: "low", text: ["On-chain mint authority is ", mintAuth, " (fixed supply)."] });

  if (m.freezeAuthority) { flags.push({ level: "med", text: ["On-chain freeze authority is ", freezeAuth, "."] }); score -= 12; }
  score -= applyToken2022Checks(m, flags);
  if (top10 && m.top10HolderPct !== null && m.top10HolderPct > 50) { flags.push({ level: "med", text: ["Top 10 non-LP holders own ", top10, " of supply."] }); score -= 10; }
  if (m.largeUnlabeledPct && m.largeUnlabeledPct > 30) { flags.push({ level: "med", text: [`Single unlabeled holder holds ${m.largeUnlabeledPct.toFixed(1)}% of supply.`] }); score -= 6; }

  const blocks: Block[] = [
    {
      kind: "p",
      heading: "Solana on-chain mint security",
      segs: [
        `Direct Solana RPC audit for ${m.tokenProgram} mint ${shortAddr(m.mint)}: total supply is `, eSupply,
        ` (${m.decimals} decimals). Mint authority is `, mintAuth,
        ", freeze authority is ", freezeAuth,
        ...(top10 ? [", and top-10 non-burn accounts hold ", top10, " of supply."] : ["."]),
      ],
    },
  ];

  if (pe && pe.data.length > 0) {
    const top = pe.data[0];
    const pPrice = L.add("Deepest pool price", usd(top.priceUsd), pe.endpoint, pe.fetchedAt, pe.source);
    const pLiq = L.add("Deepest Solana pool liquidity", compact(top.liquidity), pe.endpoint, pe.fetchedAt, pe.source, `https://www.geckoterminal.com/solana/pools/${top.address}`);
    const pVol = L.add("Deepest pool 24h volume", compact(top.vol24), pe.endpoint, pe.fetchedAt, pe.source);
    const pAge = L.add("Deepest pool age", timeAgo(top.createdAt), `${pe.endpoint} · pool_created_at`, pe.fetchedAt, pe.source);
    blocks.push({ kind: "p", heading: "On-chain DEX pools", segs: [`Found ${pe.data.length} Solana DEX pool(s). Deepest is ${top.name} on ${top.dex} (created `, pAge, `) trading at `, pPrice, ` with `, pLiq, " liquidity and ", pVol, " 24h volume."] });
    if (top.liquidity < 25_000) { flags.push({ level: "high", text: ["Thin pool liquidity (", pLiq, ") — high slippage risk."] }); score -= 15; }
  } else if (pe && pe.source === "live") {
    flags.push({ level: "info", text: ["No active Solana DEX pools returned by CoinGecko onchain API for this mint."] });
    score -= 5;
  } else {
    flags.push({ level: "info", text: ["CoinGecko pool data unavailable in this run — pool check skipped without score penalty."] });
  }

  if (jupEnv?.data) {
    const j = jupEnv.data;
    const eOut = L.add("1 SOL swap quote", `${j.outUi.toLocaleString("en-US", { maximumFractionDigits: 2 })} tokens`, jupEnv.endpoint, jupEnv.fetchedAt, "live", `https://jup.ag/swap/SOL-${m.mint}`);
    const eImp = L.add("1 SOL price impact", `${j.priceImpactPct.toFixed(3)}%`, `${jupEnv.endpoint} · priceImpactPct`, jupEnv.fetchedAt, "live");
    const sellSegs: Seg[] = j.sellable && j.sellOutSol != null && j.roundTripLossPct != null
      ? [" Sell-side reverse quote returns ", L.add("Round-trip return (SOL)", `${j.sellOutSol.toFixed(4)} SOL`, `${jupEnv.endpoint} · reverse`, jupEnv.fetchedAt, "live"), " (", L.add("Round-trip spread/loss", `${j.roundTripLossPct.toFixed(2)}%`, `${jupEnv.endpoint} · roundTripLoss`, jupEnv.fetchedAt, "live"), ")."]
      : [" Sell-side reverse quote could not be confirmed."];
    blocks.push({ kind: "p", heading: "Jupiter live swap quote", segs: [`Swapping 1 SOL via ${j.route} quotes `, eOut, " with ", eImp, " price impact.", ...sellSegs] });
  }

  return {
    id: crypto.randomUUID(),
    kind: "dd",
    title: `SPL Mint ${shortAddr(m.mint)} — on-chain audit`,
    subtitle: `Solana Mainnet-Beta · ${m.decimals} decimals`,
    verdict: verdictFrom(Math.max(8, Math.min(95, score))),
    blocks,
    flags,
    ledger: L.entries,
    charts: {},
    sources: ["live"],
  };
}

function buildWalletMemo(solEnv: Envelope<WalletAudit>): Memo {
  const L = new Ledger();
  const w = solEnv.data;
  const at = solEnv.fetchedAt;
  const ep = solEnv.endpoint;
  const eSol = L.add("Native SOL balance", `${w.solBalance.toFixed(4)} SOL`, `${ep} · getBalance`, at, "live", `https://solscan.io/account/${w.address}`);
  const eTotal = L.add("Estimated priced value (USD)", usd(w.totalUsd ?? 0), `CoinGecko /simple/token_price/solana`, at, "live");
  const eSpl = L.add("Held SPL token accounts", String(w.splTokenCount), `${ep} · getParsedTokenAccountsByOwner`, at, "live", `https://solscan.io/account/${w.address}`);
  const eTx = L.add("Recent transactions (window=20)", String(w.recentTxCount), `${ep} · getSignaturesForAddress`, at, "live", `https://solscan.io/account/${w.address}`);

  const totalUsd = w.totalUsd ?? 0;
  const stableUsd = w.topAccounts
    .filter((a) => a.symbol === "USDC" || a.symbol === "USDT" || a.symbol === "PYUSD")
    .reduce((sum, a) => sum + (a.valueUsd ?? 0), 0);
  const eStableShare = totalUsd > 0
    ? L.add("Stablecoin share", `${((stableUsd / totalUsd) * 100).toFixed(1)}%`, `Derived · stablecoin / totalUsd`, at, "live")
    : null;
  const pricedSorted = w.topAccounts.filter((a) => (a.valueUsd ?? 0) > 0).sort((a, b) => (b.valueUsd ?? 0) - (a.valueUsd ?? 0));
  const topHolding = pricedSorted[0];
  const eTopHolding = topHolding && totalUsd > 0
    ? L.add(`Top holding (${topHolding.symbol || shortAddr(topHolding.mint)})`, usd(topHolding.valueUsd ?? 0), `CoinGecko /simple/token_price/solana`, at, "live")
    : null;

  const fmtTiny = (v: number) => (v > 0 && v < 0.0001 ? "<$0.0001" : usd(v));
  const fmtAmt = (a: number) => (a >= 1_000_000 ? compact(a, "") : a.toLocaleString("en-US", { maximumFractionDigits: 4 }));
  const rows: Seg[][] = w.topAccounts.slice(0, 15).map((acc) => [
    acc.symbol ? `${acc.symbol} (${shortAddr(acc.mint)})` : shortAddr(acc.mint),
    fmtAmt(acc.amount),
    acc.priceUsd != null ? fmtTiny(acc.priceUsd) : "unpriced / likely spam",
    acc.valueUsd != null ? fmtTiny(acc.valueUsd) : "—",
  ]);

  const unpricedCount = w.topAccounts.filter((a) => a.valueUsd == null).length;
  const flags: Flag[] = [
    { level: "info", text: ["Wallet inspected via Solana Mainnet-Beta RPC + CoinGecko API: ", eTotal, " across ", eSol, " and ", eSpl, " SPL token account(s)."] },
  ];
  if (w.token2022Partial) {
    flags.push({ level: "med", text: ["Token-2022 account RPC call failed — Token-2022 holdings may be incomplete."] });
  }
  if (unpricedCount > 0) {
    flags.push({ level: "med", text: [`${unpricedCount} SPL token(s) in top holdings have no CoinGecko USD price feed (long-tail, micro-cap, or airdrop tokens).`] });
  }

  const blocks: Block[] = [
    {
      kind: "p",
      heading: "Solana wallet snapshot",
      segs: [
        `Address ${shortAddr(w.address)} holds `, eTotal, " (", eSol, ") across ", eSpl, " SPL / Token-2022 token account(s), with ", eTx, " transaction(s) in the latest RPC window.",
        ...(eStableShare ? [" Stablecoins account for ", eStableShare, " of priced value."] : []),
        ...(eTopHolding ? [" Largest single priced position is ", eTopHolding, "."] : []),
      ],
    },
  ];
  if (rows.length > 0) {
    blocks.push({ kind: "table", heading: "Top on-chain SPL token holdings", cols: ["Token / Mint", "Balance", "Price", "Value (USD)"], rows });
  }

  return {
    id: crypto.randomUUID(),
    kind: "dd",
    title: `Solana wallet ${shortAddr(w.address)} — on-chain audit`,
    subtitle: `${usd(w.totalUsd ?? 0)} · ${w.solBalance.toFixed(3)} SOL · ${w.splTokenCount} SPL tokens`,
    verdict: { label: `${w.splTokenCount} SPL tokens · RPC read`, tone: "good" },
    blocks,
    flags,
    ledger: L.entries,
    charts: {},
    sources: ["live"],
  };
}

async function fetchDetail(ctx: Ctx, coin: { id: string; name: string }): Promise<Envelope<CoinDetail> | null> {
  return tick(ctx, "coin-" + coin.id, `Pulling ${coin.name} market data & 30d history`, `/coins/${coin.id}`, async () => {
    const { json } = await getJSON<Envelope<CoinDetail>>(`/api/coin/${coin.id}`);
    return { v: json, ok: !!json, detail: json?.source === "sample" ? "sample fallback" : undefined };
  });
}
async function fetchTokenPools(ctx: Ctx, mint: string | null, name: string): Promise<Envelope<Pool[]> | null> {
  if (!mint) {
    ctx.onStep({ id: "tp-" + name, label: `${name}: no Solana mint on CoinGecko — skipping pool lookup`, status: "skip" });
    return null;
  }
  return tick(ctx, "tp-" + mint, `Finding ${name} pools on Solana`, `/onchain/networks/solana/tokens/${shortAddr(mint)}/pools`, async () => {
    const { json } = await getJSON<Envelope<Pool[]>>(`/api/pools?kind=token&mint=${mint}`);
    const real = json && json.source === "live" && json.data.length > 0 ? json : null;
    return { v: real, ok: !!real, detail: real ? undefined : "unavailable — skipped" };
  });
}

/* ------------------------------------------------------------------ */

function baseEntries(L: Ledger, env: Envelope<CoinDetail>) {
  const d = env.data, c = d.coin, at = env.fetchedAt, src = env.source;
  const url = `https://www.coingecko.com/en/coins/${c.id}`;
  const ep = `/coins/${c.id}`;
  const st = chartStats(d.chart);
  const turnover = c.mcap ? (c.vol24 / c.mcap) * 100 : null;
  const fdvRatio = c.fdv && c.mcap ? c.fdv / c.mcap : null;
  const circPct = c.circ && c.maxSupply ? (c.circ / c.maxSupply) * 100 : null;
  const pos = c.high24 > c.low24 ? ((c.price - c.low24) / (c.high24 - c.low24)) * 100 : null;
  const E = {
    price: L.add(`${c.symbol} price`, usd(c.price), `${ep} · market_data.current_price`, at, src, url),
    mcap: L.add(`${c.symbol} market cap`, compact(c.mcap), `${ep} · market_data.market_cap`, at, src, url),
    rank: L.add(`${c.symbol} market-cap rank`, c.rank ? "#" + c.rank : "unranked", `${ep} · market_cap_rank`, at, src, url),
    vol: L.add(`${c.symbol} 24h volume`, compact(c.vol24), `${ep} · market_data.total_volume`, at, src, url),
    turn: L.add(`${c.symbol} volume / market cap`, turnover != null ? turnover.toFixed(1) + "%" : "—", `derived · total_volume ÷ market_cap`, at, src),
    c24: L.add(`${c.symbol} 24h change`, pct(c.chg24), `${ep} · price_change_percentage_24h`, at, src, url),
    c7: L.add(`${c.symbol} 7d change`, pct(c.chg7d), `${ep} · price_change_percentage_7d`, at, src, url),
    c30: L.add(`${c.symbol} 30d change`, st ? pct(st.chg30) : "—", `${ep}/market_chart?days=30 · first→last`, at, src, url),
    vol30: L.add(`${c.symbol} 30d daily volatility`, st ? st.vol.toFixed(1) + "%" : "—", `derived · σ of daily log returns, market_chart`, at, src),
    lo30: L.add(`${c.symbol} 30d low`, st ? usd(st.lo) : "—", `${ep}/market_chart?days=30 · min`, at, src, url),
    hi30: L.add(`${c.symbol} 30d high`, st ? usd(st.hi) : "—", `${ep}/market_chart?days=30 · max`, at, src, url),
    ath: L.add(`${c.symbol} vs all-time high`, pct(c.athChg, 0), `${ep} · ath_change_percentage`, at, src, url),
    fdv: L.add(`${c.symbol} FDV`, compact(c.fdv), `${ep} · fully_diluted_valuation`, at, src, url),
    fdvR: L.add(`${c.symbol} FDV ÷ market cap`, fdvRatio != null ? fdvRatio.toFixed(2) + "×" : "—", `derived · fdv ÷ market_cap`, at, src),
    circ: L.add(`${c.symbol} circulating ÷ max supply`, circPct != null ? circPct.toFixed(0) + "%" : "n/a", `derived · circulating_supply ÷ max_supply`, at, src, url),
    hi24: L.add(`${c.symbol} 24h high`, usd(c.high24), `${ep} · market_data.high_24h`, at, src, url),
    lo24: L.add(`${c.symbol} 24h low`, usd(c.low24), `${ep} · market_data.low_24h`, at, src, url),
    pos: L.add(`${c.symbol} position in 24h range`, pos != null ? pos.toFixed(0) + "%" : "—", `derived · (price−low)÷(high−low)`, at, src),
  };
  return { E, st, turnover, fdvRatio, circPct, pos };
}

function poolEntries(L: Ledger, c: Coin, pe: Envelope<Pool[]> | null) {
  if (!pe || !pe.data.length) return null;
  const top = [...pe.data].sort((a, b) => b.liquidity - a.liquidity)[0];
  const ep = "/onchain/networks/solana/tokens/:mint/pools";
  const url = `https://www.geckoterminal.com/solana/pools/${top.address}`;
  return {
    top,
    name: L.add(`${c.symbol} deepest pool`, `${top.name} (${top.dex})`, ep, pe.fetchedAt, pe.source, url),
    liq: L.add(`${c.symbol} deepest-pool liquidity`, compact(top.liquidity), ep + " · reserve_in_usd", pe.fetchedAt, pe.source, url),
    vol: L.add(`${c.symbol} deepest-pool 24h volume`, compact(top.vol24), ep + " · volume_usd.h24", pe.fetchedAt, pe.source, url),
    count: L.add(`${c.symbol} pools indexed`, String(pe.data.length), ep, pe.fetchedAt, pe.source),
  };
}

function verdictFrom(score: number): Memo["verdict"] {
  if (score >= 65) return { label: "Lower risk", tone: "good", score };
  if (score >= 45) return { label: "Moderate risk", tone: "warn", score };
  return { label: "Elevated risk", tone: "bad", score };
}

function buildDD(env: Envelope<CoinDetail>, pe: Envelope<Pool[]> | null, solMintEnv?: Envelope<MintAudit> | null, jupEnv?: Envelope<JupQuote> | null): Memo {
  const L = new Ledger();
  const c = env.data.coin;
  const { E, st, turnover, fdvRatio, circPct } = baseEntries(L, env);
  const P = poolEntries(L, c, pe);
  const flags: Flag[] = [];
  let score = 72;

  if (turnover != null) {
    if (turnover < 1.5) { flags.push({ level: "high", text: ["Turnover is only ", E.turn, " of market cap — exits may be slow and prices easy to push."] }); score -= 15; }
    else if (turnover > 40) { flags.push({ level: "med", text: ["Turnover of ", E.turn, " is very high — attention-driven, expect sharp reversals."] }); score -= 8; }
    else flags.push({ level: "low", text: ["Healthy turnover: ", E.turn, " of market cap traded in 24h."] });
  }
  if (fdvRatio != null) {
    if (fdvRatio > 2) { flags.push({ level: "high", text: ["FDV is ", E.fdvR, " market cap — large unlock overhang / dilution risk."] }); score -= 12; }
    else if (fdvRatio > 1.25) { flags.push({ level: "med", text: ["FDV is ", E.fdvR, " market cap — some dilution still to come."] }); score -= 5; }
    else flags.push({ level: "low", text: ["Low dilution: FDV is only ", E.fdvR, " market cap."] });
  }
  if (c.athChg < -85) { flags.push({ level: "med", text: ["Trading ", E.ath, " from its all-time high — deep drawdown."] }); score -= 8; }
  if (st && st.vol > 8) { flags.push({ level: "med", text: ["30-day daily volatility of ", E.vol30, " — position sizing matters."] }); score -= 10; }
  if (!env.data.mint) { flags.push({ level: "info", text: ["CoinGecko lists no Solana mint for this asset, so onchain pool data was skipped."] }); score -= 5; }
  if (P) {
    if (P.top.liquidity < 100_000) { flags.push({ level: "high", text: ["Deepest Solana pool holds just ", P.liq, " — thin for anything beyond small size."] }); score -= 12; }
    else flags.push({ level: "low", text: ["Deepest Solana pool holds ", P.liq, " of liquidity."] });
  }

  const blocks: Block[] = [
    { kind: "p", heading: "Snapshot", segs: [`${c.name} (${c.symbol}) ranks `, E.rank, " by market cap, trading at ", E.price, " with a market cap of ", E.mcap, ". ", E.vol, " changed hands in the last 24 hours — ", E.turn, " of market cap."] },
    { kind: "p", heading: "Price action", segs: ["The token moved ", E.c24, " in 24h, ", E.c7, " over 7 days and ", E.c30, " over 30 days. Over the last month it traded between ", E.lo30, " and ", E.hi30, ", with daily volatility of ", E.vol30, ". It sits ", E.ath, " from its all-time high."] },
    { kind: "chart", heading: "30-day price", coinId: c.id, caption: ["Daily closes, ", E.lo30, " – ", E.hi30, "."] },
    { kind: "p", heading: "Supply & dilution", segs: c.maxSupply
      ? [E.circ, " of max supply is circulating. Fully diluted value is ", E.fdv, ", ", E.fdvR, " the current market cap."]
      : ["No hard max supply is published. Fully diluted value is ", E.fdv, ", ", E.fdvR, " the current market cap."] },
  ];
  if (P) blocks.push({ kind: "p", heading: "Solana liquidity", segs: [`${c.symbol} is indexed in `, P.count, " pools on Solana. The deepest is ", P.name, " with ", P.liq, " of liquidity and ", P.vol, " of 24h volume."] });
  else if (env.data.mint) blocks.push({ kind: "p", heading: "Solana liquidity", segs: [`Mint ${shortAddr(env.data.mint)} found, but no pool data was returned in this run.`] });

  if (solMintEnv?.data?.kind === "mint") {
    const m = solMintEnv.data;
    const mintAuth = L.add(`${c.symbol} mint authority`, m.mintAuthority ? "ACTIVE" : "RENOUNCED", `${solMintEnv.endpoint} · mintAuthority`, solMintEnv.fetchedAt, "live", `https://solscan.io/token/${m.mint}`);
    const freezeAuth = L.add(`${c.symbol} freeze authority`, m.freezeAuthority ? "ACTIVE" : "DISABLED", `${solMintEnv.endpoint} · freezeAuthority`, solMintEnv.fetchedAt, "live", `https://solscan.io/token/${m.mint}`);
    const holderEndpoint = m.holdersSource === "coingecko-pro"
      ? `/onchain/networks/solana/tokens/${m.mint}/top_holders`
      : `${solMintEnv.endpoint} · getTokenLargestAccounts`;
    const top10 = m.top10HolderPct !== null
      ? L.add(`${c.symbol} top-10 holder share`, `${m.top10HolderPct.toFixed(1)}%`, holderEndpoint, solMintEnv.fetchedAt, solMintEnv.source, `https://solscan.io/token/${m.mint}`)
      : L.add(`${c.symbol} top-10 holder share`, "unavailable", `${solMintEnv.endpoint} · getTokenLargestAccounts`, solMintEnv.fetchedAt, solMintEnv.source, `https://solscan.io/token/${m.mint}`);

    if (m.mintAuthority) { flags.push({ level: "high", text: ["On-chain mint authority is ", mintAuth, " — supply can be inflated."] }); score -= 18; }
    else flags.push({ level: "low", text: ["On-chain mint authority is ", mintAuth, " (fixed supply)."] });

    if (m.freezeAuthority) { flags.push({ level: "med", text: ["On-chain freeze authority is ", freezeAuth, "."] }); score -= 10; }
    score -= applyToken2022Checks(m, flags);
    if (m.top10RawPct != null && m.top10HolderPct != null && Math.abs(m.top10RawPct - m.top10HolderPct) >= 0.1) {
      L.add(`${c.symbol} top-10 raw (incl. LP/burn)`, `${m.top10RawPct.toFixed(1)}%`, `${holderEndpoint} · raw`, solMintEnv.fetchedAt, solMintEnv.source);
    }
    if (m.excludedHolders && m.excludedHolders.length > 0) {
      const exclPct = m.excludedHolders.reduce((a, x) => a + x.pct, 0);
      L.add(`${c.symbol} excluded LP/pool accounts`, `${m.excludedHolders.length} (${exclPct.toFixed(1)}%)`, `${holderEndpoint} · excluded`, solMintEnv.fetchedAt, solMintEnv.source);
    }
    if (m.top10HolderPct === null) {
      flags.push({ level: "info", text: ["Top-10 holder share is ", top10, " (largest-accounts query unavailable or rate-limited)."] });
    } else if (m.top10HolderPct > 50) {
      flags.push({ level: "med", text: ["Top 10 non-LP holders own ", top10, " of supply."] });
      score -= 8;
    }
    if (m.largeUnlabeledPct && m.largeUnlabeledPct > 30) {
      flags.push({ level: "med", text: [`Single unlabeled holder holds ${m.largeUnlabeledPct.toFixed(1)}% of supply.`] });
      score -= 6;
    }

    const holderSourceLabel = m.holdersSource === "coingecko-pro" ? "CoinGecko top_holders (excl. LP/burn)" : "Solana RPC non-burn accounts";
    blocks.push({
      kind: "p",
      heading: "Solana on-chain security",
      segs: [
        `Solana RPC check for ${m.tokenProgram} mint ${shortAddr(m.mint)}: mint authority is `, mintAuth,
        ", freeze authority is ", freezeAuth,
        ...(top10 ? [`, and top-10 (${holderSourceLabel}) hold `, top10, " of supply."] : ["."]),
      ],
    });
  }

    if (jupEnv?.data) {
      const j = jupEnv.data;
      const eOut = L.add(`1 SOL → ${c.symbol} quote`, `${j.outUi.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${c.symbol}`, jupEnv.endpoint, jupEnv.fetchedAt, "live", `https://jup.ag/swap/SOL-${env.data.mint}`);
      const eImp = L.add(`1 SOL swap price impact`, `${j.priceImpactPct.toFixed(3)}%`, `${jupEnv.endpoint} · priceImpactPct`, jupEnv.fetchedAt, "live");
      const sellSegs: Seg[] = j.sellable && j.sellOutSol != null && j.roundTripLossPct != null
        ? [" Reverse sell quote returns ", L.add(`${c.symbol} → SOL return`, `${j.sellOutSol.toFixed(4)} SOL`, `${jupEnv.endpoint} · reverse`, jupEnv.fetchedAt, "live"), " (", L.add("Round-trip spread", `${j.roundTripLossPct.toFixed(2)}%`, `${jupEnv.endpoint} · roundTripLoss`, jupEnv.fetchedAt, "live"), ")."]
        : [];
      blocks.push({
        kind: "p",
        heading: "Jupiter live swap quote",
        segs: [`Swapping 1 SOL via ${j.route} currently quotes `, eOut, " with ", eImp, " price impact.", ...sellSegs],
      });
    }

  return {
    id: crypto.randomUUID(), kind: "dd",
    title: `${c.name} — due-diligence memo`,
    subtitle: `${c.symbol} · ${env.data.categories.slice(0, 2).join(" · ") || "Solana"}`,
    verdict: verdictFrom(Math.max(8, Math.min(95, score))),
    blocks, flags, ledger: L.entries, charts: { [c.id]: env.data.chart },
    sources: [env.source, ...(pe ? [pe.source] : [])],
  };
}

type InsightsEnvelope = {
  available: boolean;
  unavailable?: boolean;
  error?: string;
  endpoint?: string;
  fetchedAt?: string;
  items?: Array<{ title: string; description: string; postedAt: string }>;
  olderItems?: Array<{ title: string; description: string; postedAt: string }>;
};

async function fetchCoinInsights(ctx: Ctx, coinId: string, symbol?: string, name?: string): Promise<InsightsEnvelope | null> {
  return tick(ctx, "insights-" + coinId, `Pulling CoinGecko Pro Insights for ${coinId}`, `/insights?coin_id=${coinId}`, async () => {
    const qs = new URLSearchParams({ coinId });
    if (symbol) qs.set("symbol", symbol);
    if (name) qs.set("name", name);
    const { json } = await getJSON<InsightsEnvelope>(`/api/insights?${qs.toString()}`);
    const detail = json?.unavailable
      ? "unavailable"
      : json?.items?.length
      ? `${json.items.length} recent (<=72h)`
      : "none in 72h";
    return { v: json, ok: !json?.unavailable, detail };
  });
}

function buildMove(env: Envelope<CoinDetail>, pe: Envelope<Pool[]> | null, universe: Coin[], insightsEnv?: InsightsEnvelope | null): Memo {
  const L = new Ledger();
  const c = env.data.coin;
  const { E, turnover, pos } = baseEntries(L, env);
  const P = poolEntries(L, c, pe);
  const others = universe.filter((u) => u.id !== c.id).map((u) => u.chg24).sort((a, b) => a - b);
  const med = others.length ? others[Math.floor(others.length / 2)] : 0;
  const med7 = universe.filter((u) => u.id !== c.id && u.chg7d != null).map((u) => u.chg7d as number).sort((a, b) => a - b);
  const rel = c.chg24 - med;
  const uSrc: DataSource = env.source;
  const eMed = L.add("Peer median 24h change", pct(med), `/coins/markets?category=solana-ecosystem · median of ${others.length} peers`, env.fetchedAt, uSrc);
  const eRel = L.add(`${c.symbol} vs peer median`, (rel > 0 ? "+" : "") + rel.toFixed(1) + " pp", "derived · own 24h − peer median", env.fetchedAt, uSrc);
  void med7;
  const sectorWide = Math.abs(rel) < 4 && Math.abs(c.chg24) >= 3;
  const dir = c.chg24 >= 0 ? "up" : "down";
  const recentInsights = insightsEnv?.items ?? [];
  const hasRecent = recentInsights.length > 0;
  const flags: Flag[] = insightsEnv?.unavailable
    ? [{ level: "info", text: ["CoinGecko Coin Insights API was temporarily unavailable; attribution below uses price, peers, volume and pools."] }]
    : hasRecent
    ? []
    : [{ level: "info", text: ["No recent CoinGecko Coin Insights published in the last 72h for this token; attribution below uses price, peers, volume and pools."] }];
  if (turnover != null && turnover > 20) flags.push({ level: "med", text: ["Volume surged to ", E.turn, " of market cap — move is crowd-driven, not drift."] });
  if (P && Math.abs(P.top.chg1h) > 5) flags.push({ level: "med", text: ["Deepest pool shows a ", L.add(`${c.symbol} pool 1h change`, pct(P.top.chg1h), "/onchain/.../pools · price_change_percentage.h1", pe!.fetchedAt, pe!.source), " 1-hour move — action is still live."] });

  const blocks: Block[] = [
    { kind: "p", heading: "What happened", segs: [`${c.symbol} is ${dir} `, E.c24, " in 24h and ", E.c7, " on the week. Today's range runs ", E.lo24, " – ", E.hi24, " and price is at ", E.pos, " of it."] },
    { kind: "chart", heading: "30-day context", coinId: c.id, caption: ["Is this a breakout or a bounce? 30d change: ", E.c30, "."] },
    { kind: "p", heading: "Idiosyncratic or sector-wide?", segs: [`Median Solana long-tail peer moved `, eMed, `, so ${c.symbol} is `, eRel, ` versus the pack — `, sectorWide ? "mostly a sector move." : Math.abs(rel) >= 8 ? "a token-specific move." : "partly token-specific, partly sector beta."] },
    { kind: "p", heading: "Participation", segs: [E.vol, " traded, ", E.turn, " of market cap. ", turnover != null && turnover > 20 ? "That is elevated participation: the move had real flow behind it." : "That is ordinary participation: the move may not have conviction."] },
  ];
  if (hasRecent) {
    const topInsight = recentInsights[0];
    const dateStr = topInsight.postedAt ? topInsight.postedAt.slice(0, 10) : "recent";
    const eIns = L.add(
      `${c.symbol} recent insight (${dateStr})`,
      `recent (${dateStr})`,
      insightsEnv?.endpoint ?? `/insights?coin_id=${c.id}`,
      insightsEnv?.fetchedAt ?? env.fetchedAt,
      "live"
    );
    const summary = topInsight.description ? ` — ${topInsight.description.slice(0, 200)}` : "";
    blocks.push({
      kind: "p",
      heading: `CoinGecko Pro Insights (context, ${dateStr})`,
      segs: ["Context (not necessarily causal) · ", eIns, `: ${topInsight.title}`, summary],
    });
  }
  if (P) blocks.push({ kind: "p", heading: "Onchain check", segs: [`On Solana, `, P.name, " leads with ", P.liq, " liquidity and ", P.vol, " in 24h volume."] });
  void pos;
  return {
    id: crypto.randomUUID(), kind: "move", title: `Why is ${c.symbol} ${dir}?`, subtitle: `${c.name} · 24h attribution note`,
    verdict: { label: sectorWide ? "Sector-wide move" : Math.abs(rel) >= 8 ? "Token-specific move" : "Mixed drivers", tone: "neutral" },
    blocks, flags, ledger: L.entries, charts: { [c.id]: env.data.chart }, sources: [env.source, ...(pe ? [pe.source] : [])],
  };
}

function buildCompare(a: Envelope<CoinDetail>, b: Envelope<CoinDetail>): Memo {
  const L = new Ledger();
  const A = baseEntries(L, a), B = baseEntries(L, b);
  const ca = a.data.coin, cb = b.data.coin;
  const rows: Seg[][] = [
    ["Market cap", A.E.mcap, B.E.mcap], ["Rank", A.E.rank, B.E.rank], ["24h volume", A.E.vol, B.E.vol], ["Volume / mcap", A.E.turn, B.E.turn],
    ["24h", A.E.c24, B.E.c24], ["7d", A.E.c7, B.E.c7], ["30d", A.E.c30, B.E.c30], ["30d volatility", A.E.vol30, B.E.vol30],
    ["From ATH", A.E.ath, B.E.ath], ["FDV ÷ mcap", A.E.fdvR, B.E.fdvR],
  ].map((r) => r.map((x) => (typeof x === "string" ? x : x)) as Seg[]);
  const more = (A.turnover ?? 0) > (B.turnover ?? 0) ? [ca, A, cb, B] as const : [cb, B, ca, A] as const;
  const lessDil = (A.fdvRatio ?? 9) < (B.fdvRatio ?? 9) ? [ca, A, cb, B] as const : [cb, B, ca, A] as const;
  const calmer = (A.st?.vol ?? 99) < (B.st?.vol ?? 99) ? [ca, A, cb, B] as const : [cb, B, ca, A] as const;
  const blocks: Block[] = [
    { kind: "table", heading: "Side by side", cols: ["", ca.symbol, cb.symbol], rows },
    { kind: "p", heading: "Read-across", segs: [
      `${more[0].symbol} sees heavier trading relative to size (`, more[1].E.turn, ` vs `, more[3].E.turn, `). `,
      `${lessDil[0].symbol} carries less dilution (`, lessDil[1].E.fdvR, ` vs `, lessDil[3].E.fdvR, `). `,
      `${calmer[0].symbol} has been the calmer ride (`, calmer[1].E.vol30, ` vs `, calmer[3].E.vol30, ` daily volatility).`] },
    { kind: "chart", heading: `${ca.symbol} · 30d`, coinId: ca.id, caption: [ca.symbol, " 30d: ", A.E.c30, "."] },
    { kind: "chart", heading: `${cb.symbol} · 30d`, coinId: cb.id, caption: [cb.symbol, " 30d: ", B.E.c30, "."] },
  ];
  return {
    id: crypto.randomUUID(), kind: "compare", title: `${ca.symbol} vs ${cb.symbol}`, subtitle: "Head-to-head, every cell sourced",
    verdict: null, blocks, flags: [{ level: "info", text: ["Comparison is descriptive, not a recommendation. Hover any figure to see the endpoint behind it."] }],
    ledger: L.entries, charts: { [ca.id]: a.data.chart, [cb.id]: b.data.chart }, sources: [a.source, b.source],
  };
}

async function mapLimit<T, R>(xs: T[], n: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(xs.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, xs.length || 1) }, async () => {
      while (i < xs.length) {
        const k = i++;
        out[k] = await f(xs[k]);
      }
    })
  );
  return out;
}

function buildScout(pe: Envelope<Pool[]>, mode: "new" | "trending" | "graduated" = "new", mintMap?: Map<string, MintScreenInput | null>): Memo {
  const L = new Ledger();
  const isTrending = mode !== "new";
  const ep = pe.endpoint || (isTrending ? "/onchain/networks/solana/trending_pools" : "/onchain/networks/solana/new_pools");
  const scored = pe.data.map((p) => {
    const mintInfo = p.baseMint && mintMap ? mintMap.get(p.baseMint) ?? null : null;
    const res = screenPool(p, mintInfo);
    const ref = L.add(`${p.name} liquidity`, compact(p.liquidity), ep, pe.fetchedAt, pe.source, `https://www.geckoterminal.com/solana/pools/${p.address}`);
    if (res.hardFlags.length > 0) {
      const failSrc = p.baseMint
        ? `${mintInfo?.holdersSource === "coingecko-pro" ? "CoinGecko top_holders + Solana RPC" : "Solana RPC"} · ${shortAddr(p.baseMint)}`
        : ep;
      L.add(
        `${p.name} hard fail`,
        res.hardFlags.join("; "),
        failSrc,
        pe.fetchedAt,
        pe.source,
        p.baseMint ? `https://solscan.io/token/${p.baseMint}` : undefined
      );
    }
    return { pool: p, flags: res.allFlags, ref: ref.ref, res };
  });
  scored.sort((a, b) => a.res.risk - b.res.risk);
  const verdicts: PoolVerdict[] = scored.map(({ pool, flags, ref }) => ({ pool, flags, ref }));
  const passN = scored.filter((s) => s.res.status === "pass").length;
  const waitN = scored.filter((s) => s.res.status === "wait").length;
  const failN = scored.filter((s) => s.res.status === "fail").length;

  // Breakdown of hard-fail reasons (M-C)
  const failReasonCounts = new Map<string, number>();
  for (const s of scored) {
    for (const f of s.res.hardFlags) {
      const bucket = f.includes("Top-10") ? "top-10 >60%"
        : f.includes("implausible") ? "implausible liquidity"
        : f.includes("authority") ? "mint/freeze authority"
        : f.includes("$5K") ? "liq <$5K"
        : f;
      failReasonCounts.set(bucket, (failReasonCounts.get(bucket) ?? 0) + 1);
    }
  }
  const failBreakdown = Array.from(failReasonCounts.entries())
    .map(([k, v]) => `${v} ${k}`)
    .join(", ");
  const closest = scored.find((s) => s.res.status !== "fail") ?? scored[0];
  const closestNote = passN === 0 && closest
    ? ` Closest to pass: ${closest.pool.name} (${closest.res.allFlags.join(", ") || "low risk"}).`
    : "";

  const nScr = L.add("Pools screened", String(verdicts.length), ep, pe.fetchedAt, pe.source);
  const nWait = L.add("Wait-list pools", String(waitN), "derived · <2h age, <300 txns, or unverified", pe.fetchedAt, pe.source);
  const nFail = L.add("Hard-failed pools", String(failN), "derived · live mint/freeze, >60% top10, or implausible liq", pe.fetchedAt, pe.source);
  const title = mode === "graduated" ? "Graduated-pool scout (2–48h) — Solana" : mode === "trending" ? "Trending-pool scout — Solana" : "New-pool scout — Solana";
  return {
    id: crypto.randomUUID(), kind: "scout", title, subtitle: "Ranked by risk score (on-chain + DEX rules)",
    verdict: { label: `${passN} pass · ${waitN} wait · ${failN} fail`, tone: failN === verdicts.length ? "bad" : passN > 0 ? "good" : "warn" },
    blocks: [
      { kind: "p", heading: "Brief", segs: ["Screened ", nScr, mode === "graduated" ? " graduated Solana DEX pools (2–48h, ≥$25K liq)" : isTrending ? " trending Solana DEX pools" : " freshly created Solana pools", ": ", nWait, " need wait time and ", nFail, ` failed hard safety rules${failBreakdown ? ` (${failBreakdown})` : ""}.${closestNote}`] },
      { kind: "pools", heading: "Screen results (lowest risk first)", pools: verdicts },
    ],
    flags: [{ level: "info", text: ["Hard fail: live mint/freeze authority, top-10 > 60% (CoinGecko Pro), implausible liq, or liq < $5K · Soft warn: liq < $25K, churn > 20×, 1h move > 25%, FDV > 100× · Wait: age < 2h, < 300 txns, or >=95% unverified."] }],
    ledger: L.entries, charts: {}, sources: [pe.source],
  };
}

function unavailableMemo(q: string, reason: string): Memo {
  return {
    id: crypto.randomUUID(),
    kind: "unknown",
    title: "Live data unavailable",
    subtitle: reason,
    verdict: { label: "Try again", tone: "warn" },
    blocks: [
      {
        kind: "p",
        heading: "No fabricated memo",
        segs: [`Could not complete “${q}” because ${reason}. No sample or fabricated figures were used.`],
      },
    ],
    flags: [{ level: "med", text: [reason] }],
    ledger: [],
    charts: {},
    sources: [],
  };
}

function parseCitationSegs(text: string, ledger: LedgerEntry[]): Seg[] {
  const validIds = new Set(ledger.map((e) => e.id));
  const verifiedText = verifyGroundedText(text, ledger, true);
  if (!verifiedText) return [];

  const parts = verifiedText.split(/(\[E\d+(?:\s*,\s*E\d+)*\])/g);
  const segs: Seg[] = [];
  for (const part of parts) {
    const group = part.match(/^\[(E\d+(?:\s*,\s*E\d+)*)\]$/);
    if (group) {
      const ids = group[1].split(/\s*,\s*/).filter((id) => validIds.has(id));
      ids.forEach((id, idx) => {
        if (idx > 0) segs.push(", ");
        segs.push({ ref: id });
      });
    } else if (part) {
      segs.push(part);
    }
  }
  return segs;
}

async function maybeAppendGemini(ctx: Ctx, memo: Memo, question: string): Promise<Memo> {
  const res = await tick(ctx, "llm-synth", "Synthesizing grounded AI analyst note", "/api/llm", async () => {
    try {
      const r = await fetch("/api/llm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, title: memo.title, ledger: memo.ledger }),
      });
      const json = (await r.json()) as { mode?: string; commentary?: string | null };
      return { v: json, ok: true, detail: json.mode === "gemini-llm" ? "Gemini 3.5 Flash Lite" : "rule-based (no LLM)" };
    } catch {
      return { v: { mode: "rule-based", commentary: null }, ok: false };
    }
  });
  if (res?.commentary) {
    const segs = parseCitationSegs(res.commentary, memo.ledger);
    if (segs.length > 0) {
      memo.blocks.push({
        kind: "p",
        heading: "AI Analyst Synthesis (Gemini 3.5 Flash Lite)",
        segs,
      });
    }
  }
  return memo;
}

async function buildFreeformMemo(ctx: Ctx, q: string, kind: Memo["kind"]): Promise<Memo> {
  const L = new Ledger();
  const at = new Date().toISOString();
  const topVol = [...ctx.universe].sort((a, b) => b.vol24 - a.vol24).slice(0, 3);
  const eCount = L.add("Solana tape tokens scanned", String(ctx.universe.length), "/coins/markets?category=solana-ecosystem", at, "live");
  const topRefs = topVol.map((c) => L.add(`${c.symbol} 24h volume`, compact(c.vol24), `/coins/${c.id}`, at, "live", `https://www.coingecko.com/en/coins/${c.id}`));
  const epMarket = "/coins/markets?category=solana-ecosystem";
  for (const c of ctx.universe.slice(0, 10)) {
    L.add(`${c.symbol} price`, usd(c.price), epMarket, at, "live", `https://www.coingecko.com/en/coins/${c.id}`);
    L.add(`${c.symbol} 24h change`, pct(c.chg24), epMarket, at, "live");
    L.add(`${c.symbol} 24h volume`, compact(c.vol24), epMarket, at, "live");
  }

  const res = await tick(ctx, "llm-free", "Understanding query with Gemini 3.5 Flash Lite", "/api/llm", async () => {
    try {
      const r = await fetch("/api/llm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: q,
          ledger: L.entries.map((e) => ({ id: e.id, label: e.label, display: e.display, endpoint: e.endpoint })),
          universe: ctx.universe.slice(0, 40).map((c) => ({
            symbol: c.symbol,
            name: c.name,
            price: c.price,
            mcap: c.mcap,
            vol24: c.vol24,
            chg24: Number(c.chg24.toFixed(2)),
            chg7d: c.chg7d != null ? Number(c.chg7d.toFixed(2)) : null,
          })),
        }),
      });
      const json = (await r.json()) as { mode?: string; action?: string; ticker?: string | null; commentary?: string | null };
      return { v: json, ok: true, detail: json.action || json.mode };
    } catch {
      return { v: { commentary: null }, ok: false };
    }
  });

  if (res?.action === "search" && res.ticker) {
    const hit = await tick(ctx, "search-" + res.ticker, `Searching CoinGecko for “${res.ticker}”`, "/search", async () => {
      const { json } = await getJSON<{ result: { id: string; name: string; symbol: string } | null }>(`/api/search?q=${encodeURIComponent(res.ticker!)}`);
      return { v: json?.result ?? null, ok: !!json?.result };
    });
    if (hit) {
      const env = await fetchDetail(ctx, hit);
      if (env) {
        const [pe, solMintEnv, insightsEnv] = await Promise.all([
          fetchTokenPools(ctx, env.data.mint, env.data.coin.symbol),
          env.data.mint ? fetchSolanaAudit(ctx, env.data.mint, `Checking ${env.data.coin.symbol} mint & holders on Solana`) : Promise.resolve(null),
          kind === "move" ? fetchCoinInsights(ctx, env.data.coin.id, env.data.coin.symbol, env.data.coin.name) : Promise.resolve(null),
        ]);
        if (kind === "move") return maybeAppendGemini(ctx, buildMove(env, pe, ctx.universe, insightsEnv), q);
        const mintAudit = solMintEnv?.data?.kind === "mint" ? (solMintEnv as Envelope<MintAudit>) : null;
        const jupEnv = env.data.mint && mintAudit ? await fetchJupiterQuote(ctx, env.data.mint, mintAudit.data.decimals, env.data.coin.symbol) : null;
        return maybeAppendGemini(ctx, buildDD(env, pe, mintAudit, jupEnv), q);
      }
    }
  }

  if (res?.action === "chat" && res.commentary) {
    return {
      id: crypto.randomUUID(),
      kind: "dd",
      title: "Tail Notes AI",
      subtitle: "Conversational Assistant · Solana RPC & CoinGecko Ready",
      verdict: { label: "Agent ready", tone: "good" },
      blocks: [{ kind: "p", heading: "Reply", segs: [res.commentary] }],
      flags: [],
      ledger: [],
      charts: {},
      sources: ["live"],
    };
  }

  if (res?.mode === "rule-based") {
    return unavailableMemo(
      q,
      "Free-form questions need GEMINI_API_KEY. Try: “Due diligence on POPCAT”, “Compare JUP vs RAY”, “Scout new pools”, or paste a Solana mint/wallet address"
    );
  }
  if (res?.mode === "rate-limited") {
    return unavailableMemo(q, "AI rate limit reached (12 req/min). Please wait a moment and try again");
  }

  if (res?.commentary) {
    const segs = parseCitationSegs(res.commentary, L.entries);
    if (segs.length === 0) return unavailableMemo(q, "AI market summary failed grounding verification");
    return {
      id: crypto.randomUUID(),
      kind: "dd",
      title: `Market research: “${q.slice(0, 48)}”`,
      subtitle: "Grounded Gemini 3.5 Flash Lite · Live Solana Tape",
      verdict: { label: "AI Market Brief", tone: "neutral" },
      blocks: [
        { kind: "p", heading: "AI Analyst Answer (Gemini 3.5 Flash Lite)", segs },
        { kind: "p", heading: "Live tape context", segs: ["Scanned ", eCount, " Solana tokens. Highest 24h volume leaders include ", topVol[0]?.symbol ?? "—", " (", topRefs[0] ?? "—", ")."] },
      ],
      flags: [{ level: "info", text: ["Answer verified against live CoinGecko Solana ecosystem snapshot (", eCount, " tokens)."] }],
      ledger: L.entries,
      charts: {},
      sources: ["live"],
    };
  }
  return unavailableMemo(q, "no matching live CoinGecko token was found");
}

export async function runAgent(q: string, ctx: Ctx): Promise<Memo> {
  const lower = q.toLowerCase().trim();

  if (/^(hi|hello|hey|halo|yo|sup|whats up|what's up|how are you|how are u|apa kabar|pagi|siang|malam|thanks|thank you|makasih|test|tes|help|apa|siapa)([?!.\s].*)?$/i.test(lower) && lower.split(/\s+/).length <= 5) {
    return {
      id: crypto.randomUUID(),
      kind: "dd",
      title: "Tail Notes AI — ready to research",
      subtitle: "Solana RPC · CoinGecko API · Gemini 3.5 Flash Lite",
      verdict: { label: "Agent ready", tone: "good" },
      blocks: [
        {
          kind: "p",
          heading: "How to use Tail Notes",
          segs: [
            "Ask me to audit any Solana token (e.g. “Due diligence on POPCAT”), explain a move (“Why did WIF move?”), compare two assets (“Compare JUP vs RAY”), screen DEX pools (“Scout new pools” or “Scout trending pools”), or paste any Solana wallet address.",
          ],
        },
      ],
      flags: [],
      ledger: [],
      charts: {},
      sources: ["live"],
    };
  }

  // Direct Solana wallet or mint address detection
  const addrMatch = q.match(/\b[1-9A-HJ-NP-Za-km-z]{32,44}\b/);
  if (addrMatch) {
    const addr = addrMatch[0];
    const solEnv = await fetchSolanaAudit(ctx, addr, `Inspecting Solana address ${shortAddr(addr)}`);
    if (!solEnv) {
      return {
        id: crypto.randomUUID(),
        kind: "dd",
        title: `Solana RPC unavailable for ${shortAddr(addr)}`,
        subtitle: "Mainnet-Beta RPC failed to respond",
        verdict: { label: "RPC unavailable", tone: "bad" },
        blocks: [{ kind: "p", heading: "Error", segs: [`Could not fetch on-chain state for ${shortAddr(addr)} from Solana RPC. Please try again.`] }],
        flags: [{ level: "high", text: ["Solana RPC request failed — no unverified on-chain data was fabricated."] }],
        ledger: [],
        charts: {},
        sources: [],
      };
    }
    if (solEnv.data.kind === "program") {
      return buildProgramMemo(solEnv as Envelope<ProgramAudit>);
    }
    if (solEnv.data.kind === "wallet") {
      const memo = buildWalletMemo(solEnv as Envelope<WalletAudit>);
      return maybeAppendGemini(ctx, memo, q);
    }
    if (solEnv.data.kind === "mint") {
      const mintEnv = solEnv as Envelope<MintAudit>;
      let contractStatus = 0;
      const [contractEnv, pe, jupEnv] = await Promise.all([
        tick(ctx, "cg-contract-" + addr.slice(0, 8), "Checking CoinGecko Solana contract registry", `/coins/solana/contract/${shortAddr(addr)}`, async () => {
          const { json, status } = await getJSON<Envelope<CoinDetail>>(`/api/coin/${encodeURIComponent(addr)}?by=contract`);
          contractStatus = status;
          const detail = json ? json.data.coin.symbol : status === 404 ? "unlisted — on-chain only" : "CoinGecko lookup failed — showing on-chain only";
          return { v: json, ok: !!json || status === 404, detail };
        }),
        fetchTokenPools(ctx, addr, shortAddr(addr)),
        fetchJupiterQuote(ctx, addr, mintEnv.data.decimals, shortAddr(addr)),
      ]);
      if (contractEnv) {
        return maybeAppendGemini(ctx, buildDD(contractEnv, pe, mintEnv, jupEnv), q);
      }
      const mintMemo = buildMintOnlyMemo(mintEnv, pe, jupEnv);
      if (contractStatus !== 404) {
        mintMemo.flags.unshift({ level: "med", text: ["CoinGecko lookup failed (rate limit or network error) — showing on-chain Solana RPC + DEX data only."] });
      }
      return maybeAppendGemini(ctx, mintMemo, q);
    }
  }

  const isGraduatedPool = /graduat|2.?48/.test(lower);
  const isTrendingPool = isGraduatedPool || /trending pool|hot pool|top pool/.test(lower);
  const kind: Memo["kind"] = isTrendingPool || /new pool|scout|fresh pool|pools?\b.*(screen|new|today)|screen/.test(lower) ? "scout"
    : /\bvs\.?\b|compare|versus/.test(lower) ? "compare"
    : /why|moved?\b|pump|dump|drop|rall|crash|surge|jump|spik/.test(lower) ? "move" : "dd";

  if (kind === "scout") {
    const poolKind = isGraduatedPool ? "graduated" : isTrendingPool ? "trending" : "new";
    const pe = await tick(ctx, "pools", isGraduatedPool ? "Fetching graduated Solana pools (2–48h)" : isTrendingPool ? "Fetching trending Solana pools" : "Fetching newest Solana pools", isGraduatedPool ? "/onchain/pools/megafilter" : `/onchain/networks/solana/${poolKind}_pools`, async () => {
      const { json } = await getJSON<Envelope<Pool[]>>(`/api/pools?kind=${poolKind}`);
      return { v: json, ok: !!json, detail: json?.source === "sample" ? "sample fallback" : undefined };
    });
    if (!pe || pe.source === "sample") {
      return unavailableMemo(q, "CoinGecko onchain pool API was unavailable or rate-limited");
    }
    let poolList = pe.data;
    if (isGraduatedPool) {
      const nowMs = Date.now();
      const grad = pe.data.filter((p) => {
        const ageH = (nowMs - new Date(p.createdAt).getTime()) / 3_600_000;
        return Number.isFinite(ageH) && ageH >= 2 && ageH <= 48 && p.liquidity >= 25_000;
      });
      if (grad.length >= 3) poolList = grad;
      else {
        const liqFiltered = pe.data.filter((p) => p.liquidity >= 25_000);
        if (liqFiltered.length >= 3) poolList = liqFiltered;
      }
    }
    const poolByMint = new Map<string, string>();
    for (const p of poolList) {
      if (p.baseMint && !poolByMint.has(p.baseMint)) poolByMint.set(p.baseMint, p.address);
    }
    const mints = Array.from(poolByMint.keys());
    const mintMap = new Map<string, MintScreenInput | null>();
    if (mints.length > 0) {
      await tick(ctx, "pool-mints", `Checking on-chain mint authority for ${mints.length} pools`, "Solana RPC + CoinGecko top_holders", async () => {
        const res = await mapLimit(mints, 4, async (m) => {
          const poolAddr = poolByMint.get(m) ?? "";
          const { json, status } = await getJSON<Envelope<MintAudit>>(`/api/solana?address=${encodeURIComponent(m)}&pool=${encodeURIComponent(poolAddr)}`);
          const mintInfo = json?.data?.kind === "mint"
            ? { ...json.data, excludedCount: json.data.excludedHolders?.length ?? 0 }
            : null;
          return [m, mintInfo, status === 429] as const;
        });
        res.forEach(([m, info]) => mintMap.set(m, info));
        const rateLimitedCount = res.filter(([, , rl]) => rl).length;
        return {
          v: res,
          ok: rateLimitedCount === 0,
          detail: rateLimitedCount > 0 ? `${res.filter(([, i]) => !!i).length} audited (${rateLimitedCount} rate limited, retry)` : `${res.filter(([, i]) => !!i).length} audited`,
        };
      });
    }
    const scopedPe: Envelope<Pool[]> = { ...pe, data: poolList };
    const scoutMode = isGraduatedPool ? "graduated" : isTrendingPool ? "trending" : "new";
    return maybeAppendGemini(ctx, buildScout(scopedPe, scoutMode, mintMap), q);
  }

  const coins: Array<{ id: string; name: string; symbol?: string }> = resolveCoins(q, ctx.universe);
  if (kind === "compare" && coins.length < 2) {
    const missingTerms = candidateWords(q)
      .filter((w) => !coins.some((c) => c.symbol?.toLowerCase() === w || c.id === w || c.name.toLowerCase() === w))
      .slice(0, 2 - coins.length);
    if (missingTerms.length > 0) {
      const searched = await Promise.all(
        missingTerms.map((term) =>
          tick(ctx, "search-" + term, `Searching CoinGecko for ${term.toUpperCase()}`, `/search?query=${term}`, async () => {
            const { json } = await getJSON<{ result?: { id: string; name: string; symbol: string } | null }>(`/api/search?q=${encodeURIComponent(term)}`);
            const hit = json?.result ?? null;
            return { v: hit, ok: !!hit, detail: hit ? `${hit.symbol}` : "not found" };
          })
        )
      );
      for (const hit of searched) {
        if (hit && !coins.some((c) => c.id === hit.id)) coins.push(hit);
      }
    }
  }
  if (coins.length === 0) return buildFreeformMemo(ctx, q, kind);

  if (kind === "compare" && coins.length >= 2) {
    const [a, b] = await Promise.all([fetchDetail(ctx, coins[0]), fetchDetail(ctx, coins[1])]);
    if (!a || !b || a.source === "sample" || b.source === "sample") {
      return unavailableMemo(q, "CoinGecko market data was unavailable or rate-limited");
    }
    return maybeAppendGemini(ctx, buildCompare(a, b), q);
  }

  const env = await fetchDetail(ctx, coins[0]);
  if (!env || env.source === "sample") {
    return unavailableMemo(q, "CoinGecko market data was unavailable or rate-limited");
  }
  const [pe, solMintEnv, insightsEnv] = await Promise.all([
    fetchTokenPools(ctx, env.data.mint, env.data.coin.symbol),
    env.data.mint
      ? fetchSolanaAudit(ctx, env.data.mint, `Checking ${env.data.coin.symbol} mint & holders on Solana`)
      : Promise.resolve(null),
    kind === "move" ? fetchCoinInsights(ctx, env.data.coin.id, env.data.coin.symbol, env.data.coin.name) : Promise.resolve(null),
  ]);
  if (kind === "move") {
    return maybeAppendGemini(ctx, buildMove(env, pe, ctx.universe, insightsEnv), q);
  }
  const mintAudit = solMintEnv?.data?.kind === "mint" ? (solMintEnv as Envelope<MintAudit>) : null;
  const jupEnv = env.data.mint && mintAudit ? await fetchJupiterQuote(ctx, env.data.mint, mintAudit.data.decimals, env.data.coin.symbol) : null;
  return maybeAppendGemini(ctx, buildDD(env, pe, mintAudit, jupEnv), q);
}
