export function usd(n: number | null | undefined, max = 2): string {
  if (n == null || !isFinite(n)) return "—";
  const a = Math.abs(n);
  if (a >= 1) return "$" + n.toLocaleString("en-US", { maximumFractionDigits: max });
  if (a >= 0.01) return "$" + n.toFixed(4);
  if (a === 0) return "$0";
  if (a < 0.000001) return n < 0 ? "-<$0.000001" : "<$0.000001";
  const decimals = Math.min(8, Math.max(4, -Math.floor(Math.log10(a)) + 2));
  return "$" + Number(n.toPrecision(3)).toFixed(decimals);
}
export function compact(n: number | null | undefined, prefix = "$"): string {
  if (n == null || !isFinite(n)) return "—";
  const a = Math.abs(n);
  const f = (v: number, s: string) => prefix + v.toFixed(v >= 100 ? 0 : v >= 10 ? 1 : 2) + s;
  if (a >= 1e12) return f(n / 1e12, "T");
  if (a >= 1e9) return f(n / 1e9, "B");
  if (a >= 1e6) return f(n / 1e6, "M");
  if (a >= 1e3) return f(n / 1e3, "K");
  return prefix + n.toFixed(0);
}
export function pct(n: number | null | undefined, d = 1): string {
  if (n == null || !isFinite(n)) return "—";
  return (n > 0 ? "+" : "") + n.toFixed(d) + "%";
}
export function shortAddr(a: string): string {
  return a.length > 12 ? a.slice(0, 4) + "…" + a.slice(-4) : a;
}
export function timeAgo(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 90) return Math.round(s) + "s ago";
  if (s < 5400) return Math.round(s / 60) + "m ago";
  if (s < 129600) return Math.round(s / 3600) + "h ago";
  return Math.round(s / 86400) + "d ago";
}
export function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}
