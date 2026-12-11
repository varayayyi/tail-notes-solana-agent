const URL_ = process.env.UPSTASH_REDIS_REST_URL?.trim();
const TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();

export const storeReady = Boolean(URL_ && TOKEN);

export type RedisResult = { result?: unknown; error?: string };

export async function redis(cmds: unknown[][]): Promise<RedisResult[]> {
  if (!storeReady) throw new Error("store_not_configured");
  const r = await fetch(`${URL_}/pipeline`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(cmds),
    cache: "no-store",
    signal: AbortSignal.timeout(3000),
  });
  if (!r.ok) throw new Error(`redis_${r.status}`);
  const out = (await r.json()) as RedisResult[];
  if (!Array.isArray(out) || out.some((x) => Boolean(x?.error))) {
    throw new Error("redis_cmd_error");
  }
  return out;
}

/** Normalizes IPv6 addresses to /64 subnet prefix so rotating hosts share one rate-limit bucket. */
export function normalizeIp(raw: string): string {
  const ip = raw.trim().toLowerCase();
  if (!ip.includes(":")) return ip || "local";
  const clean = ip.replace(/^::ffff:/, "");
  if (!clean.includes(":")) return clean;
  const [left, right] = clean.split("::");
  const lParts = left ? left.split(":").filter(Boolean) : [];
  const rParts = right !== undefined ? right.split(":").filter(Boolean) : [];
  const missing = Math.max(0, 8 - lParts.length - rParts.length);
  const full = [...lParts, ...Array(missing).fill("0"), ...rParts].slice(0, 8);
  return `${full.slice(0, 4).map((p) => p.padStart(4, "0")).join(":")}::/64`;
}

export function getClientIp(req: Request): string {
  const raw =
    req.headers.get("x-real-ip")?.trim() ||
    req.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
    "local";
  return normalizeIp(raw);
}

type Bucket = { count: number; resetAt: number };
const g = globalThis as unknown as { __routeRateMap?: Map<string, Bucket> };
const memMap = (g.__routeRateMap ??= new Map());

export async function checkRouteLimit(
  prefix: string,
  ip: string,
  perMinLimit: number,
  dailyIpLimit: number,
  failClosed = false
): Promise<{ limited: boolean; unavailable: boolean }> {
  if (storeReady) {
    try {
      const now = Date.now();
      const day = new Date(now).toISOString().slice(0, 10);
      const minKey = `tailnotes:rl:${prefix}:${ip}:${Math.floor(now / 60_000)}`;
      const dayKey = `tailnotes:rld:${prefix}:${ip}:${day}`;
      const res = await redis([
        ["INCR", minKey],
        ["EXPIRE", minKey, 70],
        ["INCR", dayKey],
        ["EXPIRE", dayKey, 90_000],
      ]);
      const minCount = Number(res[0]?.result ?? 0);
      const dayCount = Number(res[2]?.result ?? 0);
      if (minCount > perMinLimit || dayCount > dailyIpLimit) {
        return { limited: true, unavailable: false };
      }
      return { limited: false, unavailable: false };
    } catch {
      if (failClosed && process.env.VERCEL_ENV === "production") {
        return { limited: false, unavailable: true };
      }
      return { limited: false, unavailable: false };
    }
  }

  if (failClosed && process.env.VERCEL_ENV === "production") {
    return { limited: false, unavailable: true };
  }

  const now = Date.now();
  const key = `${prefix}:${ip}`;
  if (memMap.size > 500) {
    for (const [k, v] of memMap.entries()) {
      if (v.resetAt <= now) memMap.delete(k);
    }
  }
  const existing = memMap.get(key);
  if (!existing || existing.resetAt <= now) {
    memMap.set(key, { count: 1, resetAt: now + 60_000 });
    return { limited: false, unavailable: false };
  }
  if (existing.count >= perMinLimit) {
    return { limited: true, unavailable: false };
  }
  existing.count += 1;
  return { limited: false, unavailable: false };
}
