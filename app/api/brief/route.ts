import type { DailyBrief } from "../cron/brief/route";
import { checkRouteLimit, getClientIp, redis, storeReady } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const lim = await checkRouteLimit("brief", getClientIp(req), 120, 3000, false);
  if (lim.limited) return Response.json({ error: "rate_limited" }, { status: 429 });
  if (!storeReady) {
    return Response.json({
      available: false,
      reason: "First autonomous Daily Brief is scheduled around 06:00 WIB (23:00 UTC).",
    });
  }

  try {
    const [latestRes, histRes] = await redis([
      ["GET", "brief:latest"],
      ["LRANGE", "brief:history", 0, 6],
    ]);

    const rawLatest = typeof latestRes?.result === "string" ? latestRes.result : null;
    if (!rawLatest) {
      return Response.json({
        available: false,
        reason: "First autonomous Daily Brief is scheduled around 06:00 WIB (23:00 UTC).",
      });
    }

    const brief = JSON.parse(rawLatest) as DailyBrief;
    const rawHist = Array.isArray(histRes?.result) ? (histRes.result as unknown[]) : [];
    const history: DailyBrief[] = [];
    for (const item of rawHist) {
      if (typeof item === "string") {
        try {
          history.push(JSON.parse(item) as DailyBrief);
        } catch {
          // ignore malformed history entry
        }
      }
    }

    return Response.json({ available: true, brief, history });
  } catch {
    return Response.json({
      available: false,
      reason: "Daily Brief store temporarily unavailable; try again shortly.",
    });
  }
}
