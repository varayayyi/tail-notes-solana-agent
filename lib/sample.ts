import type { Coin, CoinDetail, Pool } from "./types";

// Clearly-labelled SAMPLE data, used only when CoinGecko can't be reached or rate-limits us.
function rng(seed: number) {
  let s = seed;
  return () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
}
function walk(seed: number, n: number, start: number, drift: number, vol: number): number[] {
  const r = rng(seed);
  const out: number[] = [];
  let p = start;
  for (let i = 0; i < n; i++) {
    p = p * (1 + drift + (r() - 0.5) * vol);
    out.push(p);
  }
  const k = start / out[0];
  return out.map((v) => v * k);
}

type Seed = [string, string, string, number, number, number, number, number, number, number | null, number | null, number];
// id, symbol, name, price, mcap, rank, vol24, chg24, chg7d, circ, max, athChg
const SEEDS: Seed[] = [
  ["jupiter-exchange-solana", "JUP", "Jupiter", 0.412, 1.43e9, 62, 98e6, 3.4, -6.2, 3.5e9, 10e9, -78],
  ["bonk", "BONK", "Bonk", 0.0000142, 1.12e9, 78, 143e6, -4.1, 8.9, 78.5e12, 93.5e12, -68],
  ["dogwifcoin", "WIF", "dogwifhat", 0.842, 840e6, 96, 188e6, 6.8, 14.2, 998e6, 998e6, -90],
  ["pyth-network", "PYTH", "Pyth Network", 0.118, 678e6, 112, 41e6, 1.2, -2.4, 5.7e9, 10e9, -88],
  ["jito-governance-token", "JTO", "Jito", 1.38, 480e6, 138, 36e6, -2.7, -9.1, 349e6, 1e9, -86],
  ["raydium", "RAY", "Raydium", 1.62, 468e6, 141, 52e6, 2.1, 4.3, 289e6, 555e6, -81],
  ["popcat", "POPCAT", "Popcat", 0.276, 270e6, 188, 64e6, 11.9, 27.5, 980e6, null, -87],
  ["orca", "ORCA", "Orca", 1.08, 66e6, 411, 5.4e6, -0.9, -3.8, 61e6, null, -92],
  ["tensor", "TNSR", "Tensor", 0.092, 38e6, 602, 4.1e6, -7.5, -18.4, 410e6, 1e9, -94],
  ["drift-protocol", "DRIFT", "Drift", 0.31, 71e6, 380, 7.7e6, 5.2, 9.9, 233e6, 1e9, -88],
  ["marinade", "MNDE", "Marinade", 0.052, 24e6, 785, 0.6e6, -1.6, -5.5, 462e6, 1e9, -96],
  ["kamino", "KMNO", "Kamino", 0.061, 190e6, 255, 14e6, 0.8, 3.1, 3.1e9, 10e9, -62],
];

export const SAMPLE_COINS: Coin[] = SEEDS.map((s, i) => {
  const [id, symbol, name, price, mcap, rank, vol24, chg24, chg7d, circ, max, athChg] = s;
  const spark = walk(100 + i * 7, 168, price / (1 + chg7d / 100), (chg7d / 100) / 168, 0.03);
  const last = spark[spark.length - 1];
  const k = price / last;
  const sp = spark.map((v) => v * k);
  return {
    id, symbol, name,
    image: "",
    price, mcap, rank, vol24, chg24, chg7d,
    ath: price / (1 + athChg / 100), athChg,
    high24: price * (1 + Math.abs(chg24) / 200 + 0.01), low24: price * (1 - Math.abs(chg24) / 200 - 0.01),
    circ, maxSupply: max, totalSupply: max ?? circ, fdv: max ? price * max : null,
    spark: sp,
  };
});

export function sampleDetail(id: string): CoinDetail | null {
  const coin = SAMPLE_COINS.find((c) => c.id === id);
  if (!coin) return null;
  const idx = SAMPLE_COINS.indexOf(coin);
  const pts = walk(900 + idx * 13, 30, coin.price / (1 + (coin.chg7d ?? 0) / 100 * 2.2), ((coin.chg7d ?? 0) / 100 * 2.2) / 30, 0.07);
  const k = coin.price / pts[pts.length - 1];
  const now = Date.now();
  const chart = pts.map((v, i) => [now - (29 - i) * 86400000, v * k] as [number, number]);
  return {
    coin,
    categories: ["Solana Ecosystem", "Sample data"],
    mint: null,
    description: "Sample record — live CoinGecko data was unavailable.",
    homepage: null,
    chart,
  };
}

export const SAMPLE_POOLS: Pool[] = [
  { address: "SAMPLE1", name: "NEWCAT / SOL", dex: "raydium", priceUsd: 0.00042, liquidity: 18400, vol24: 212000, chg1h: 14.2, chg24: 88.1, fdv: 420000, createdAt: new Date(Date.now() - 3 * 3600e3).toISOString(), txns24: 1840 },
  { address: "SAMPLE2", name: "MOONDOG / SOL", dex: "meteora", priceUsd: 0.0071, liquidity: 142000, vol24: 530000, chg1h: -2.1, chg24: 12.4, fdv: 7100000, createdAt: new Date(Date.now() - 9 * 3600e3).toISOString(), txns24: 5120 },
  { address: "SAMPLE3", name: "JUPCAT / SOL", dex: "orca", priceUsd: 0.113, liquidity: 960000, vol24: 1900000, chg1h: 0.4, chg24: 5.2, fdv: 22000000, createdAt: new Date(Date.now() - 20 * 3600e3).toISOString(), txns24: 9800 },
  { address: "SAMPLE4", name: "RUGME / SOL", dex: "pumpswap", priceUsd: 0.0000021, liquidity: 4100, vol24: 66000, chg1h: -31, chg24: -64, fdv: 210000, createdAt: new Date(Date.now() - 1.5 * 3600e3).toISOString(), txns24: 900 },
  { address: "SAMPLE5", name: "SOLFROG / USDC", dex: "raydium", priceUsd: 0.0388, liquidity: 61000, vol24: 120000, chg1h: 1.1, chg24: 3.3, fdv: 3880000, createdAt: new Date(Date.now() - 14 * 3600e3).toISOString(), txns24: 2100 },
  { address: "SAMPLE6", name: "ZZZ / SOL", dex: "meteora", priceUsd: 0.00092, liquidity: 27500, vol24: 18000, chg1h: 0.2, chg24: -1.4, fdv: 920000, createdAt: new Date(Date.now() - 6 * 3600e3).toISOString(), txns24: 310 },
];
