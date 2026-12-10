export type DataSource = "live" | "sample";

export type Coin = {
  id: string;
  symbol: string;
  name: string;
  image: string;
  price: number;
  mcap: number;
  rank: number | null;
  vol24: number;
  chg24: number;
  chg7d: number | null;
  ath: number;
  athChg: number;
  high24: number;
  low24: number;
  circ: number | null;
  maxSupply: number | null;
  totalSupply: number | null;
  fdv: number | null;
  spark: number[];
};

export type CoinDetail = {
  coin: Coin;
  categories: string[];
  mint: string | null;
  description: string;
  homepage: string | null;
  chart: [number, number][]; // 30d, [ts, price]
};

export type Pool = {
  address: string;
  baseMint?: string | null;
  name: string;
  dex: string;
  priceUsd: number;
  liquidity: number;
  vol24: number;
  chg1h: number;
  chg24: number;
  fdv: number | null;
  createdAt: string;
  txns24: number;
};

export type Envelope<T> = { source: DataSource; fetchedAt: string; endpoint: string; data: T; note?: string };

export type Seg = string | { ref: string };

export type LedgerEntry = {
  id: string;
  label: string;
  display: string;
  endpoint: string;
  fetchedAt: string;
  source: DataSource;
  url?: string;
};

export type Block =
  | { kind: "p"; heading: string; segs: Seg[] }
  | { kind: "table"; heading: string; cols: string[]; rows: Seg[][] }
  | { kind: "chart"; heading: string; coinId: string; caption: Seg[] }
  | { kind: "pools"; heading: string; pools: PoolVerdict[] };

export type PoolVerdict = { pool: Pool; flags: string[]; ref: string };

export type Flag = { level: "high" | "med" | "low" | "info"; text: Seg[] };

export type Memo = {
  id: string;
  kind: "dd" | "move" | "compare" | "scout" | "unknown";
  title: string;
  subtitle: string;
  verdict: { label: string; tone: "good" | "warn" | "bad" | "neutral"; score?: number } | null;
  blocks: Block[];
  flags: Flag[];
  ledger: LedgerEntry[];
  charts: Record<string, [number, number][]>;
  sources: DataSource[];
};

export type Step = { id: string; label: string; endpoint?: string; status: "run" | "ok" | "skip" | "fail"; ms?: number; detail?: string };
