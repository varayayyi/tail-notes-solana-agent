import { getPools } from "@/lib/cg";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  const u = new URL(req.url);
  const kind = (u.searchParams.get("kind") ?? "new") as "new" | "trending" | "token";
  const mint = u.searchParams.get("mint") ?? undefined;
  return Response.json(await getPools(kind, mint));
}
