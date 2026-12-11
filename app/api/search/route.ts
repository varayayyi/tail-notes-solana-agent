import { searchCoin } from "@/lib/cg";
import { checkRouteLimit, getClientIp } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const lim = await checkRouteLimit("search", getClientIp(req), 90, 1500, false);
  if (lim.limited) return Response.json({ error: "rate_limited" }, { status: 429 });
  const q = new URL(req.url).searchParams.get("q") ?? "";
  if (!q.trim()) return Response.json({ result: null });
  return Response.json({ result: await searchCoin(q.trim()) });
}
