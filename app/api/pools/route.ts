import { getPools } from "@/lib/cg";
import { checkRouteLimit, getClientIp } from "@/lib/store";

export const dynamic = "force-dynamic";

const ALLOWED_KINDS = new Set(["new", "trending", "graduated", "token"]);
const BASE58_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export async function GET(req: Request) {
  const lim = await checkRouteLimit("pools", getClientIp(req), 120, 3000, false);
  if (lim.limited) return Response.json({ error: "rate_limited" }, { status: 429 });
  const u = new URL(req.url);
  const rawKind = u.searchParams.get("kind") ?? "new";
  if (!ALLOWED_KINDS.has(rawKind)) {
    return Response.json({ error: "Invalid pool kind" }, { status: 400 });
  }
  const kind = rawKind as "new" | "trending" | "graduated" | "token";
  const mint = u.searchParams.get("mint")?.trim();

  if (kind === "token") {
    if (!mint || !BASE58_RE.test(mint)) {
      return Response.json({ error: "Invalid Solana token mint" }, { status: 400 });
    }
  }

  return Response.json(await getPools(kind, mint));
}
