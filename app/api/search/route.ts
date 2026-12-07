import { searchCoin } from "@/lib/cg";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams.get("q") ?? "";
  if (!q.trim()) return Response.json({ result: null });
  return Response.json({ result: await searchCoin(q.trim()) });
}
