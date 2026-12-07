export const dynamic = "force-dynamic";

const SOL_MINT = "So11111111111111111111111111111111111111112";
const ONE_SOL_LAMPORTS = 1_000_000_000;

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const outputMint = searchParams.get("mint")?.trim() || "";
  const decimals = Number(searchParams.get("decimals") || "6");

  if (!outputMint || outputMint === SOL_MINT) {
    return Response.json({ error: "Valid non-SOL output mint required" }, { status: 400 });
  }

  const urls = [
    `https://lite-api.jup.ag/swap/v1/quote?inputMint=${SOL_MINT}&outputMint=${encodeURIComponent(outputMint)}&amount=${ONE_SOL_LAMPORTS}&slippageBps=50`,
    `https://quote-api.jup.ag/v6/quote?inputMint=${SOL_MINT}&outputMint=${encodeURIComponent(outputMint)}&amount=${ONE_SOL_LAMPORTS}&slippageBps=50`,
  ];

  for (const url of urls) {
    try {
      const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(6000) });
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
        const sellUrl = url.includes("lite-api.jup.ag")
          ? `https://lite-api.jup.ag/swap/v1/quote?inputMint=${encodeURIComponent(outputMint)}&outputMint=${SOL_MINT}&amount=${encodeURIComponent(q.outAmount)}&slippageBps=50`
          : `https://quote-api.jup.ag/v6/quote?inputMint=${encodeURIComponent(outputMint)}&outputMint=${SOL_MINT}&amount=${encodeURIComponent(q.outAmount)}&slippageBps=50`;
        const sellRes = await fetch(sellUrl, { cache: "no-store", signal: AbortSignal.timeout(5000) });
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
