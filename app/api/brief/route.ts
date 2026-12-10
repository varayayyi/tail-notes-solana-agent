import type { DailyBrief } from "../cron/brief/route";

export const dynamic = "force-dynamic";

const g = globalThis as unknown as { __latestBrief?: DailyBrief };

export async function GET() {
  const redisUrl = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();

  if (redisUrl && redisToken) {
    try {
      const res = await fetch(`${redisUrl}/get/brief:latest`, {
        headers: { Authorization: `Bearer ${redisToken}` },
        cache: "no-store",
        signal: AbortSignal.timeout(2500),
      });
      if (res.ok) {
        const json = (await res.json()) as { result?: string | null };
        if (json.result) {
          return Response.json({ available: true, brief: JSON.parse(json.result) as DailyBrief });
        }
      }
    } catch {
      // fall through to in-memory or unavailable
    }
  }

  if (g.__latestBrief) {
    return Response.json({ available: true, brief: g.__latestBrief });
  }

  return Response.json({
    available: false,
    reason:
      "No autonomous Daily Brief has been stored yet. Vercel Cron runs /api/cron/brief daily at 06:00 WIB (23:00 UTC); configure UPSTASH_REDIS_REST_URL & UPSTASH_REDIS_REST_TOKEN to persist briefs.",
  });
}
