import { getPools, getTopTokenHolders, isProPlan } from "@/lib/cg";
import { inspectSolanaAddress } from "@/lib/solana";
import { screenPool, selectBriefPools } from "@/lib/screen";
import { redis, storeReady } from "@/lib/store";
import type { Pool } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export type DailyBrief = {
  generatedAt: string;
  trigger: "cron" | "manual";
  source: "live";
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

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) {
    return Response.json({ error: "cron_secret_missing" }, { status: 503 });
  }
  if (req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!storeReady) {
    return Response.json({ error: "store_not_configured" }, { status: 503 });
  }

  const ua = (req.headers.get("user-agent") || "").toLowerCase();
  const trigger: "cron" | "manual" =
    ua.includes("vercel-cron") || req.headers.has("x-vercel-cron") ? "cron" : "manual";

  const [gradEnv, newEnv] = await Promise.all([getPools("graduated"), getPools("new")]);
  const { pools: top, endpoints } = selectBriefPools(gradEnv, newEnv);

  if (top.length === 0) {
    return Response.json({ ok: false, error: "live_pool_data_unavailable" }, { status: 502 });
  }

  const checked = await mapLimit(top, 4, async (p) => {
    const mintInfo = p.baseMint
      ? await inspectSolanaAddress(p.baseMint)
          .then((r) => (r.kind === "mint" ? r : null))
          .catch(() => null)
      : null;
    if (mintInfo && isProPlan && p.baseMint) {
      const proHolders = await getTopTokenHolders(p.baseMint, [p.address]);
      if (proHolders) {
        mintInfo.top10HolderPct = proHolders.top10Pct;
        mintInfo.largeUnlabeledPct = proHolders.largeUnlabeledPct;
        mintInfo.programOwnedPct = proHolders.programOwnedPct;
        mintInfo.holdersSource = "coingecko-pro";
      } else {
        mintInfo.holdersSource = mintInfo.top10HolderPct !== null ? "solana-rpc" : "unavailable";
      }
    } else if (mintInfo) {
      mintInfo.holdersSource = mintInfo.top10HolderPct !== null ? "solana-rpc" : "unavailable";
    }
    const res = screenPool(p, mintInfo);
    return { pool: p, res };
  });

  checked.sort((a, b) => a.res.risk - b.res.risk);

  const nonFailed = checked.filter((c) => c.res.hardFlags.length === 0);
  const failed = checked.filter((c) => c.res.hardFlags.length > 0);
  const pickedSource = nonFailed.length > 0 ? nonFailed.slice(0, 5) : [];

  const brief: DailyBrief = {
    generatedAt: new Date().toISOString(),
    trigger,
    source: "live",
    endpoint: `${endpoints.join(" + ")} + ${isProPlan ? "CoinGecko top_holders + " : ""}Solana RPC`,
    totalScreened: checked.length,
    counts: {
      pass: checked.filter((c) => c.res.status === "pass").length,
      wait: checked.filter((c) => c.res.status === "wait").length,
      fail: checked.filter((c) => c.res.status === "fail").length,
    },
    picked: pickedSource.map(({ pool, res }) => ({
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
    dropped: failed.map(({ pool, res }) => ({
      name: pool.name,
      address: pool.address,
      why: res.hardFlags,
    })),
  };

  await redis([
    ["SET", "brief:latest", JSON.stringify(brief)],
    ["LPUSH", "brief:history", JSON.stringify(brief)],
    ["LTRIM", "brief:history", 0, 29],
  ]);

  return Response.json({
    ok: true,
    persisted: true,
    trigger,
    n: checked.length,
    counts: brief.counts,
    at: brief.generatedAt,
  });
}
