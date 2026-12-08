import { getCoin, getCoinByContract } from "@/lib/cg";
export const dynamic = "force-dynamic";
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const by = new URL(req.url).searchParams.get("by");
  try {
    const r = by === "contract" ? await getCoinByContract(id) : await getCoin(id);
    if (!r) return Response.json({ error: "not_found" }, { status: 404 });
    return Response.json(r);
  } catch {
    return Response.json({ error: "upstream_error" }, { status: 502 });
  }
}
