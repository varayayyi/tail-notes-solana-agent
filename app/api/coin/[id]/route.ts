import { getCoin } from "@/lib/cg";
export const dynamic = "force-dynamic";
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const r = await getCoin(id);
  if (!r) return Response.json({ error: "not_found" }, { status: 404 });
  return Response.json(r);
}
