import { isValidSolanaAddress } from "@/lib/solana";
import { checkRouteLimit, getClientIp } from "@/lib/store";

export const dynamic = "force-dynamic";

const SOL_MINT = "So11111111111111111111111111111111111111112";
const ONE_SOL_LAMPORTS = 1_000_000_000;

export async function GET(req: Request) {
  const lim = await checkRouteLimit("jupiter", getClientIp(req), 90, 1500, false);
  if (lim.limited) return Response.json({ error: "rate_limited" }, { status: 429 });
  const { searchParams } = new URL(req.url);
  const outputMint = searchParams.get("mint")?.trim() || "";
  const decimalsParam = searchParams.get("decimals");
  const rawDecimals = decimalsParam === null ? 6 : Number(decimalsParam);
  if (!Number.isInteger(rawDecimals) || rawDecimals < 0 || rawDecimals > 18) {
    return Response.json({ error: "Invalid decimals (must be integer 0..18)" }, { status: 400 });
  }
  const decimals = rawDecimals;

  if (!outputMint || outputMint === SOL_MINT || !isValidSolanaAddress(outputMint)) {
    return Response.json({ error: "Valid non-SOL base58 output mint required" }, { status: 400 });
  }

  const jupKey = process.env.JUPITER_API_KEY?.trim();
  const headers: Record<string, string> = jupKey ? { "x-api-key": jupKey } : {};
  const urls = [
    ...(jupKey
      ? [`https://api.jup.ag/swap/v2/order?inputMint=${SOL_MINT}&outputMint=${encodeURIComponent(outputMint)}&amount=${ONE_SOL_LAMPORTS}&slippageBps=50`]
      : []),
    `https://lite-api.jup.ag/swap/v1/quote?inputMint=${SOL_MINT}&outputMint=${encodeURIComponent(outputMint)}&amount=${ONE_SOL_LAMPORTS}&slippageBps=50`,
  ];

  for (const url of urls) {
    try {
      const res = await fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(6000) });
      if (!res.ok) continue;
      const q = (await res.json()) as {
        outAmount?: string;
        priceImpactPct?: string;
        routePlan?: Array<{ swapInfo?: { label?: string } }>;
      };
      if (!q.outAmount) continue;

      const outUi = Number(q.outAmount) / Math.pow(10, Number.isFinite(decimals) ? decimals : 6);
      const impactPct = q.priceImpactPct ? Number(q.priceImpactPct) * 100 : 0;
      const route = (q.routePlan || [])
        .map((r) => r.swapInfo?.label)
        .filter(Boolean)
        .slice(0, 3)
        .join(" → ");

      let sellOutSol: number | null = null;
      let roundTripLossPct: number | null = null;
      let sellable = false;
      try {
        const sellUrl = url.includes("api.jup.ag")
          ? `https://api.jup.ag/swap/v2/order?inputMint=${encodeURIComponent(outputMint)}&outputMint=${SOL_MINT}&amount=${encodeURIComponent(q.outAmount)}&slippageBps=50`
          : `https://lite-api.jup.ag/swap/v1/quote?inputMint=${encodeURIComponent(outputMint)}&outputMint=${SOL_MINT}&amount=${encodeURIComponent(q.outAmount)}&slippageBps=50`;
        const sellRes = await fetch(sellUrl, { headers, cache: "no-store", signal: AbortSignal.timeout(5000) });
        if (sellRes.ok) {
          const sq = (await sellRes.json()) as { outAmount?: string };
          if (sq.outAmount && Number(sq.outAmount) > 0) {
            sellOutSol = Number(sq.outAmount) / ONE_SOL_LAMPORTS;
            roundTripLossPct = Math.max(0, (1 - sellOutSol) * 100);
            sellable = true;
          }
        }
      } catch {
        // leave sellOutSol null if sell-side quote timed out
      }

      return Response.json({
        source: "live",
        fetchedAt: new Date().toISOString(),
        endpoint: "Jupiter Swap Quote API (1 SOL round-trip)",
        data: {
          inSol: 1,
          outUi,
          priceImpactPct: impactPct,
          route: route || "Jupiter Aggregator",
          sellOutSol,
          roundTripLossPct,
          sellable,
        },
      });
    } catch {
      continue;
    }
  }

  return Response.json({ error: "Jupiter quote unavailable" }, { status: 502 });
}
