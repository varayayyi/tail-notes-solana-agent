import { getPools } from "@/lib/cg";
import { inspectSolanaAddress } from "@/lib/solana";
import { screenPool } from "@/lib/screen";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export type DailyBrief = {
  generatedAt: string;
  endpoint: string;
  totalScreened: number;
  counts: { pass: number; wait: number; fail: number };
  picked: Array<{
    name: string;
    dex: string;
    address: string;
    baseMint: string | null;
    liquidity: number;
    vol24: number;
    risk: number;
    status: "pass" | "wait" | "fail";
    flags: string[];
  }>;
  dropped: Array<{ name: string; address: string; why: string[] }>;
};

const g = globalThis as unknown as { __latestBrief?: DailyBrief };

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  const poolsEnv = await getPools("new");
  if (poolsEnv.source !== "live" || poolsEnv.data.length === 0) {
    return Response.json({ ok: false, error: "pool_data_unavailable" }, { status: 502 });
  }

  const top = poolsEnv.data.slice(0, 12);
  const checked = await Promise.all(
    top.map(async (p) => {
      const mintInfo = p.baseMint
        ? await inspectSolanaAddress(p.baseMint)
            .then((r) => (r.kind === "mint" ? r : null))
            .catch(() => null)
        : null;
      const res = screenPool(p, mintInfo);
      return { pool: p, res };
    })
  );

  checked.sort((a, b) => a.res.risk - b.res.risk);

  const brief: DailyBrief = {
    generatedAt: new Date().toISOString(),
    endpoint: "/onchain/networks/solana/new_pools + Solana RPC",
    totalScreened: checked.length,
    counts: {
      pass: checked.filter((c) => c.res.status === "pass").length,
      wait: checked.filter((c) => c.res.status === "wait").length,
      fail: checked.filter((c) => c.res.status === "fail").length,
    },
    picked: checked.slice(0, 5).map(({ pool, res }) => ({
      name: pool.name,
      dex: pool.dex,
      address: pool.address,
      baseMint: pool.baseMint ?? null,
      liquidity: pool.liquidity,
      vol24: pool.vol24,
      risk: res.risk,
      status: res.status,
      flags: res.allFlags,
    })),
    dropped: checked
      .filter((c) => c.res.hardFlags.length > 0)
      .map(({ pool, res }) => ({ name: pool.name, address: pool.address, why: res.hardFlags })),
  };

  g.__latestBrief = brief;

  const redisUrl = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (redisUrl && redisToken) {
    try {
      await fetch(`${redisUrl}/pipeline`, {
        method: "POST",
        headers: { Authorization: `Bearer ${redisToken}`, "Content-Type": "application/json" },
        body: JSON.stringify([
          ["SET", "brief:latest", JSON.stringify(brief)],
          ["LPUSH", "brief:history", JSON.stringify(brief)],
          ["LTRIM", "brief:history", 0, 13],
        ]),
        signal: AbortSignal.timeout(3000),
      });
    } catch {
      // keep in-memory fallback
    }
  }

  return Response.json({ ok: true, n: checked.length, counts: brief.counts, persisted: Boolean(redisUrl && redisToken) });
}
