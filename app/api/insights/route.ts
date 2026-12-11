import { getCoinInsights } from "@/lib/cg";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const coinId = new URL(req.url).searchParams.get("coinId")?.trim() || "";
  if (!coinId || coinId.length > 100) {
    return Response.json({ error: "Invalid coinId" }, { status: 400 });
  }
  const res = await getCoinInsights(coinId);
  if (!res) {
    return Response.json({ available: false, items: [] });
  }
  return Response.json({ available: true, ...res });
}
