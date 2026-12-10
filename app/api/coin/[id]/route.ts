import { getCoin, getCoinByContract, UpstreamError } from "@/lib/cg";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const by = new URL(req.url).searchParams.get("by");
  try {
    const r = by === "contract" ? await getCoinByContract(id) : await getCoin(id);
    if (!r) return Response.json({ error: "not_found" }, { status: 404 });
    return Response.json(r);
  } catch (e) {
    if (e instanceof UpstreamError) {
      const status = e.status === 429 ? 429 : 502;
      return Response.json(
        { error: e.status === 429 ? "rate_limited" : "upstream_error", message: "CoinGecko rate-limited or unavailable; try again shortly." },
        { status }
      );
    }
    return Response.json({ error: "upstream_error" }, { status: 502 });
  }
}
