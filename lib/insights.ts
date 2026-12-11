export type CoinInsightItem = {
  title: string;
  description: string;
  postedAt: string;
  isRecent72h?: boolean;
};

/** Filters CoinGecko Coin Insights by word-boundary coin symbol/name and splits <=72h recent vs older background. */
export function filterCoinInsights(
  items: CoinInsightItem[],
  symbol?: string,
  name?: string,
  nowMs = Date.now()
): { recent: CoinInsightItem[]; older: CoinInsightItem[] } {
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns: RegExp[] = [];
  if (symbol && symbol.trim().length >= 2) patterns.push(new RegExp(`\\b${esc(symbol.trim())}\\b`, "i"));
  if (name && name.trim().length >= 2) patterns.push(new RegExp(`\\b${esc(name.trim())}\\b`, "i"));

  const relevant =
    patterns.length > 0
      ? items.filter((it) => patterns.some((re) => re.test(`${it.title} ${it.description}`)))
      : items;

  const recent: CoinInsightItem[] = [];
  const older: CoinInsightItem[] = [];
  const MAX_AGE_MS = 72 * 3600_000;

  for (const it of relevant) {
    const ts = new Date(it.postedAt).getTime();
    const isRecent = Number.isFinite(ts) && nowMs - ts <= MAX_AGE_MS;
    if (isRecent) recent.push({ ...it, isRecent72h: true });
    else older.push({ ...it, isRecent72h: false });
  }
  return { recent, older };
}
