import { getMarkets } from "@/lib/cg";
import { checkRouteLimit, getClientIp } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const lim = await checkRouteLimit("markets", getClientIp(req), 120, 3000, false);
  if (lim.limited) return Response.json({ error: "rate_limited" }, { status: 429 });
  return Response.json(await getMarkets());
}
