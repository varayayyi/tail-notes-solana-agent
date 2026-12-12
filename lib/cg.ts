import type { Coin, CoinDetail, DataSource, Envelope, Pool } from "./types";
import { SAMPLE_COINS, SAMPLE_POOLS } from "./sample";
import { computeTop10Holders, findDexVaultAddresses, type ExcludedHolder } from "./holders";
import { type CoinInsightItem, filterCoinInsights } from "./insights";
export { filterCoinInsights, type CoinInsightItem };

const plan = process.env.COINGECKO_API_PLAN === "pro" ? "pro" : "demo";
const KEY = process.env.COINGECKO_API_KEY || "";
export const isProPlan = Boolean(KEY && plan === "pro");
const BASE = isProPlan ? "https://pro-api.coingecko.com/api/v3" : "https://api.coingecko.com/api/v3";

export class UpstreamError extends Error {
  status: number;
  constructor(status: number) {
    super(`CoinGecko ${status}`);
    this.status = status;
  }
}

type CacheEntry = { at: number; data: unknown };
const g = globalThis as unknown as { __cgCache?: Map<string, CacheEntry> };
const cache = (g.__cgCache ??= new Map());

async function cgWithTime<T>(path: string, ttl = 60_000): Promise<{ data: T; at: number }> {
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < ttl) return { data: hit.data as T, at: hit.at };
  try {
    const headers: Record<string, string> = { accept: "application/json" };
    if (KEY) headers[plan === "pro" ? "x-cg-pro-api-key" : "x-cg-demo-api-key"] = KEY;
    let res = await fetch(BASE + path, { headers, cache: "no-store", signal: AbortSignal.timeout(12_000) });
    if (res.status === 429) {
      await new Promise((r) => setTimeout(r, 2500)); // free tier: one polite retry
      res = await fetch(BASE + path, { headers, cache: "no-store", signal: AbortSignal.timeout(12_000) });
    }
    if (!res.ok) throw new UpstreamError(res.status);
    const data = (await res.json()) as T;
    if (cache.size >= 200) {
      const oldest = cache.keys().next().value;
      if (oldest) cache.delete(oldest);
    }
    const at = Date.now();
    cache.set(path, { at, data });
    return { data, at };
  } catch (e) {
    if (hit) return { data: hit.data as T, at: hit.at }; // stale beats nothing
    throw e;
  }
}

export async function cg<T>(path: string, ttl = 60_000): Promise<T> {
  const { data } = await cgWithTime<T>(path, ttl);
  return data;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
const STABLE = /^(usdt|usdc|usds|pyusd|usde|fdusd|dai|usdy|usd1|usdg|susd|eusd|usdb|usdd|tusd|usdp|usdx|ausd|syrupusdc)/i;
const JUNK_SYM = /(usd|eur|gbp|btc|eth|gold|xaut|paxg|buidl|ustb|jaaa|ousg|prime|jlp|sofid|jupsol|msol|jitosol|bsol|lst)/i;
const JUNK_EXACT = /^(sol|link|aave|ena|render|trump|wlfi|usx|cash|nvdax|tslax|aaplx|googlx|metax|crclx|coinx|mstrx|spyx|qqqx|hoodx|ohm|strk|inj|cake|sui|apt|sei|tia|arb|op|matic|pol|avax|near|atom|dot|ada|xrp|ltc|bch|trx|ton|shib|pepe|floki|usyc)$/i;
const JUNK_NAME = /(xstock|treasury|fund|tokenized|gold|stable|yield|liquid|vault|credit|bond|t-bill|money market|institutional|dollar|euro)/i;
const WRAPPED = /(wrapped|bridged|staked|jito staked|marinade staked|binance staked|binance-peg|wormhole|portal)/i;

export function marketToCoin(m: any): Coin {
  return {
    id: m.id, symbol: String(m.symbol).toUpperCase(), name: m.name, image: m.image ?? "",
    price: m.current_price ?? 0, mcap: m.market_cap ?? 0, rank: m.market_cap_rank ?? null,
    vol24: m.total_volume ?? 0, chg24: m.price_change_percentage_24h ?? 0,
    chg7d: m.price_change_percentage_7d_in_currency ?? null,
    ath: m.ath ?? 0, athChg: m.ath_change_percentage ?? 0, high24: m.high_24h ?? 0, low24: m.low_24h ?? 0,
    circ: m.circulating_supply ?? null, maxSupply: m.max_supply ?? null, totalSupply: m.total_supply ?? null,
    fdv: m.fully_diluted_valuation ?? null, spark: m.sparkline_in_7d?.price ?? [],
  };
}

export async function getMarkets(): Promise<Envelope<Coin[]>> {
  const endpoint = "/coins/markets?vs_currency=usd&category=solana-ecosystem";
  try {
    const raw = await cg<any[]>(
      `/coins/markets?vs_currency=usd&category=solana-ecosystem&order=market_cap_desc&per_page=250&page=1&sparkline=true&price_change_percentage=24h,7d`,
    );
    const coins = raw
      .filter((m) => !STABLE.test(m.symbol) && !WRAPPED.test(m.name) && m.market_cap_rank != null && m.market_cap_rank >= 120 && m.market_cap_rank <= 3000 && !JUNK_SYM.test(m.symbol) && !JUNK_EXACT.test(m.symbol) && !JUNK_NAME.test(m.name) && m.sparkline_in_7d?.price?.length)
      .map(marketToCoin)
      .slice(0, 100);
    if (coins.length < 5) throw new Error("empty");
    return { source: "live", fetchedAt: new Date().toISOString(), endpoint, data: coins };
  } catch {
    return { source: "sample", fetchedAt: new Date().toISOString(), endpoint, data: SAMPLE_COINS, note: "CoinGecko unavailable or rate-limited — showing SAMPLE data." };
  }
}

function buildCoinDetail(d: any, chartRaw: any): CoinDetail {
  const md = d.market_data ?? {};
  const coin: Coin = {
    id: d.id, symbol: String(d.symbol).toUpperCase(), name: d.name, image: d.image?.small ?? d.image?.large ?? "",
    price: md.current_price?.usd ?? 0, mcap: md.market_cap?.usd ?? 0, rank: d.market_cap_rank ?? null,
    vol24: md.total_volume?.usd ?? 0, chg24: md.price_change_percentage_24h ?? 0, chg7d: md.price_change_percentage_7d ?? null,
    ath: md.ath?.usd ?? 0, athChg: md.ath_change_percentage?.usd ?? 0, high24: md.high_24h?.usd ?? 0, low24: md.low_24h?.usd ?? 0,
    circ: md.circulating_supply ?? null, maxSupply: md.max_supply ?? null, totalSupply: md.total_supply ?? null,
    fdv: md.fully_diluted_valuation?.usd ?? null, spark: md.sparkline_7d?.price ?? [],
  };
  return {
    coin,
    categories: (d.categories ?? []).filter(Boolean).slice(0, 5),
    mint: d.platforms?.solana || null,
    description: String(d.description?.en ?? "").replace(/<[^>]+>/g, "").slice(0, 280),
    homepage: d.links?.homepage?.[0] || null,
    chart: (chartRaw?.prices ?? []) as [number, number][],
  };
}

export async function getCoin(id: string): Promise<Envelope<CoinDetail> | null> {
  const endpoint = `/coins/${id}`;
  try {
    const { data: d, at } = await cgWithTime<any>(`/coins/${encodeURIComponent(id)}?localization=false&tickers=false&community_data=false&developer_data=false&sparkline=true`, 300_000);
    const chartRaw = await cg<any>(`/coins/${encodeURIComponent(id)}/market_chart?vs_currency=usd&days=30&interval=daily`, 300_000).catch(() => ({ prices: [] }));
    return { source: "live", fetchedAt: new Date(at).toISOString(), endpoint, data: buildCoinDetail(d, chartRaw) };
  } catch (e) {
    if (e instanceof UpstreamError && e.status === 404) return null;
    throw e;
  }
}

export async function getCoinByContract(mint: string): Promise<Envelope<CoinDetail> | null> {
  const endpoint = `/coins/solana/contract/${mint}`;
  try {
    const { data: d, at } = await cgWithTime<any>(`/coins/solana/contract/${encodeURIComponent(mint)}`, 300_000);
    if (!d?.id) return null;
    const chartRaw = await cg<any>(`/coins/${encodeURIComponent(d.id)}/market_chart?vs_currency=usd&days=30&interval=daily`, 300_000).catch(() => ({ prices: [] }));
    return { source: "live", fetchedAt: new Date(at).toISOString(), endpoint, data: buildCoinDetail(d, chartRaw) };
  } catch (e) {
    if (e instanceof UpstreamError && e.status === 404) return null;
    throw e;
  }
}

function toPool(p: any): Pool {
  const a = p.attributes ?? {};
  const rawBaseId = p.relationships?.base_token?.data?.id as string | undefined;
  const baseMint = rawBaseId && rawBaseId.startsWith("solana_") ? rawBaseId.slice("solana_".length) : null;
  return {
    address: a.address ?? p.id, baseMint, name: a.name ?? "?", dex: p.relationships?.dex?.data?.id ?? "dex",
    priceUsd: Number(a.base_token_price_usd ?? 0), liquidity: Number(a.reserve_in_usd ?? 0),
    vol24: Number(a.volume_usd?.h24 ?? 0), chg1h: Number(a.price_change_percentage?.h1 ?? 0), chg24: Number(a.price_change_percentage?.h24 ?? 0),
    fdv: a.fdv_usd != null ? Number(a.fdv_usd) : null, createdAt: a.pool_created_at ?? new Date().toISOString(),
    txns24: Number(a.transactions?.h24?.buys ?? 0) + Number(a.transactions?.h24?.sells ?? 0),
  };
}

export async function getPools(kind: "new" | "trending" | "graduated" | "token", mint?: string): Promise<Envelope<Pool[]>> {
  const path =
    kind === "token" && mint ? `/onchain/networks/solana/tokens/${mint}/pools?page=1`
    : kind === "graduated" && isProPlan ? `/onchain/pools/megafilter?networks=solana&reserve_in_usd_min=25000&pool_created_hour_min=2&pool_created_hour_max=48&sort=h24_volume_usd_desc`
    : kind === "trending" || kind === "graduated" ? `/onchain/networks/solana/trending_pools?page=1`
    : `/onchain/networks/solana/new_pools?page=1`;
  const endpoint = path.split("?")[0].replace(mint ?? "§", ":mint");
  try {
    const { data: raw, at } = await cgWithTime<any>(path, 45_000);
    const mapped = ((raw.data ?? []) as any[]).map(toPool);
    const pools = (
      kind === "new"
        ? mapped
            .filter((p: Pool) => p.liquidity >= 500)
            .sort((a: Pool, b: Pool) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        : mapped.sort((a: Pool, b: Pool) => b.liquidity - a.liquidity)
    ).slice(0, 12);
    return { source: "live", fetchedAt: new Date(at).toISOString(), endpoint, data: pools };
  } catch {
    return { source: "sample", fetchedAt: new Date().toISOString(), endpoint, data: kind === "token" ? [] : SAMPLE_POOLS, note: "SAMPLE pools (CoinGecko onchain unavailable)." };
  }
}

export async function getTopTokenHolders(
  mint: string,
  poolAddresses: string[] = []
): Promise<{
  top10Pct: number;
  top10RawPct: number;
  poolSupplyPct: number;
  largeUnlabeledPct: number | null;
  programOwnedPct: number | null;
  excluded: ExcludedHolder[];
  holders: Array<{ address: string; label?: string | null; amount: number; pct: number }>;
  fetchedAt: string;
  endpoint: string;
} | null> {
  if (!isProPlan) return null;
  const endpoint = `/onchain/networks/solana/tokens/${mint}/top_holders`;
  try {
    const { data: raw, at } = await cgWithTime<any>(
      `/onchain/networks/solana/tokens/${encodeURIComponent(mint)}/top_holders?holders=10`,
      120_000
    );
    const rawHolders = (raw?.data?.attributes?.holders ?? []) as Array<{
      address?: string;
      label?: string | null;
      amount?: string | number;
      percentage?: string | number;
    }>;
    if (rawHolders.length === 0) return null;
    const holders = rawHolders.slice(0, 10).map((h) => ({
      address: String(h.address ?? ""),
      label: h.label ?? null,
      amount: Number(h.amount ?? 0),
      pct: Number(h.percentage ?? 0),
    }));
    const rpcUrl = process.env.SOLANA_RPC_URL?.trim() || "https://api.mainnet-beta.solana.com";
    const dexVaults = await findDexVaultAddresses(holders.map((h) => h.address), rpcUrl);
    const computed = computeTop10Holders(holders, poolAddresses, dexVaults);
    return {
      top10Pct: computed.top10ExLpPct,
      top10RawPct: computed.top10RawPct,
      poolSupplyPct: computed.poolSupplyPct,
      largeUnlabeledPct: computed.largeUnlabeledPct,
      programOwnedPct: computed.programOwnedPct,
      excluded: computed.excluded,
      holders: computed.kept,
      fetchedAt: new Date(at).toISOString(),
      endpoint,
    };
  } catch {
    return null;
  }
}

export async function getCoinInsights(coinId: string): Promise<{
  ok: boolean;
  error?: string;
  items: CoinInsightItem[];
  fetchedAt: string;
  endpoint: string;
}> {
  const endpoint = `/insights?coin_id=${coinId}`;
  if (!isProPlan) {
    return { ok: false, error: "plan_not_pro", items: [], fetchedAt: new Date().toISOString(), endpoint };
  }
  try {
    const { data: raw, at } = await cgWithTime<Array<{
      title?: string;
      description?: string;
      posted_at?: string;
    }>>(`/insights?coin_id=${encodeURIComponent(coinId)}&per_page=5`, 180_000);
    if (!Array.isArray(raw) || raw.length === 0) {
      return { ok: true, items: [], fetchedAt: new Date(at).toISOString(), endpoint };
    }
    const items = raw
      .filter((x) => x?.title)
      .slice(0, 5)
      .map((x) => ({
        title: String(x.title).trim(),
        description: String(x.description ?? "").trim(),
        postedAt: String(x.posted_at ?? ""),
      }));
    return { ok: true, items, fetchedAt: new Date(at).toISOString(), endpoint };
  } catch (e) {
    return {
      ok: false,
      error: e instanceof UpstreamError ? `upstream_${e.status}` : "insights_unavailable",
      items: [],
      fetchedAt: new Date().toISOString(),
      endpoint,
    };
  }
}

export async function searchCoin(q: string): Promise<{ id: string; name: string; symbol: string } | null> {
  try {
    const r = await cg<any>(`/search?query=${encodeURIComponent(q)}`, 300_000);
    const c = (r.coins ?? [])[0];
    return c ? { id: c.id, name: c.name, symbol: String(c.symbol).toUpperCase() } : null;
  } catch {
    return null;
  }
}

export async function getWalletTokenPrices(mints: string[]): Promise<{
  solPriceUsd: number | null;
  prices: Record<string, number>;
  symbols: Record<string, string>;
}> {
  const prices: Record<string, number> = {};
  const symbols: Record<string, string> = {};
  let solPriceUsd: number | null = null;

  try {
    const solRes = await cg<Record<string, { usd?: number }>>(`/simple/price?ids=solana&vs_currencies=usd`, 45_000);
    solPriceUsd = solRes?.solana?.usd ?? null;
  } catch { /* ignore */ }

  const unique = Array.from(new Set(mints)).slice(0, 60);
  if (unique.length > 0) {
    for (let i = 0; i < unique.length; i += 30) {
      const chunk = unique.slice(i, i + 30);
      try {
        const tp = await cg<Record<string, { usd?: number }>>(
          `/simple/token_price/solana?contract_addresses=${encodeURIComponent(chunk.join(","))}&vs_currencies=usd`,
          45_000
        );
        for (const [k, v] of Object.entries(tp ?? {})) {
          if (typeof v?.usd === "number") prices[k] = v.usd;
        }
      } catch { /* ignore */ }
    }

    const pricedMints = Object.keys(prices).slice(0, 10);
    await Promise.all(
      pricedMints.map(async (mint) => {
        try {
          const info = await cg<any>(`/coins/solana/contract/${encodeURIComponent(mint)}`, 300_000);
          if (info?.symbol) symbols[mint] = String(info.symbol).toUpperCase();
        } catch { /* ignore */ }
      })
    );
  }

  return { solPriceUsd, prices, symbols };
}
export type { DataSource };
