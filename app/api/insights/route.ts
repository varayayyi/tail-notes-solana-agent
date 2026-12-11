import { filterCoinInsights, getCoinInsights } from "@/lib/cg";
import { checkRouteLimit, getClientIp } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const coinId = searchParams.get("coinId")?.trim() || "";
  const symbol = searchParams.get("symbol")?.trim() || "";
  const name = searchParams.get("name")?.trim() || "";

  if (!coinId || coinId.length > 100) {
    return Response.json({ error: "Invalid coinId" }, { status: 400 });
  }

  const ip = getClientIp(req);
  const lim = await checkRouteLimit("insights", ip, 90, 1500, false);
  if (lim.limited) {
    return Response.json({ error: "rate_limited" }, { status: 429 });
  }

  const res = await getCoinInsights(coinId);
  if (!res.ok) {
    return Response.json({
      available: false,
      unavailable: true,
      error: res.error ?? "insights_unavailable",
      endpoint: res.endpoint,
      fetchedAt: res.fetchedAt,
      items: [],
      olderItems: [],
    });
  }

  const { recent, older } = filterCoinInsights(res.items, symbol || undefined, name || undefined);
  return Response.json({
    available: recent.length > 0 || older.length > 0,
    unavailable: false,
    endpoint: res.endpoint,
    fetchedAt: res.fetchedAt,
    items: recent,
    olderItems: older,
  });
}
