import { NextResponse } from "next/server";
import { inspectSolanaAddress, isValidSolanaAddress } from "@/lib/solana";
import { getPools, getTopTokenHolders, getWalletTokenPrices, isProPlan } from "@/lib/cg";
import { checkRouteLimit, getClientIp } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const address = searchParams.get("address")?.trim() || "";
  const poolHint = searchParams.get("pool")?.trim() || "";

  if (!address || !isValidSolanaAddress(address)) {
    return NextResponse.json({ error: "Invalid Solana address" }, { status: 400 });
  }

  const ip = getClientIp(req);
  const lim = await checkRouteLimit("solana", ip, 90, 1500, false);
  if (lim.limited) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  try {
    const data = await inspectSolanaAddress(address);
    if (data.kind === "mint") {
      if (isProPlan) {
        const tokenPools = await getPools("token", address).catch(() => null);
        const poolAddrs = [
          ...(poolHint && isValidSolanaAddress(poolHint) ? [poolHint] : []),
          ...(tokenPools?.source === "live" ? tokenPools.data.map((p) => p.address) : []),
        ];
        const proHolders = await getTopTokenHolders(address, poolAddrs);
        if (proHolders) {
          data.top10HolderPct = proHolders.top10Pct;
          data.top10RawPct = proHolders.top10RawPct;
          data.largeUnlabeledPct = proHolders.largeUnlabeledPct;
          data.programOwnedPct = proHolders.programOwnedPct;
          data.excludedHolders = proHolders.excluded;
          data.largestHolders = proHolders.holders.map((h) => ({
            address: h.address,
            owner: h.label ?? undefined,
            amount: h.amount,
            pct: h.pct,
          }));
          data.holdersSource = "coingecko-pro";
        } else {
          data.holdersSource = data.top10HolderPct !== null ? "solana-rpc" : "unavailable";
        }
      } else {
        data.holdersSource = data.top10HolderPct !== null ? "solana-rpc" : "unavailable";
      }
    }
    if (data.kind === "wallet") {
      const mints = data.topAccounts.map((a) => a.mint);
      const { solPriceUsd, prices, symbols } = await getWalletTokenPrices(mints);
      let totalUsd = solPriceUsd ? data.solBalance * solPriceUsd : 0;
      data.solPriceUsd = solPriceUsd;
      const enriched = data.topAccounts
        .map((acc) => {
          const p = prices[acc.mint] ?? prices[acc.mint.toLowerCase()] ?? null;
          const val = p !== null ? acc.amount * p : null;
          if (val !== null) totalUsd += val;
          return {
            ...acc,
            symbol: symbols[acc.mint] ?? symbols[acc.mint.toLowerCase()] ?? undefined,
            priceUsd: p,
            valueUsd: val,
          };
        })
        .sort((a, b) => (b.valueUsd ?? -1) - (a.valueUsd ?? -1) || b.amount - a.amount);
      const priced = enriched.filter((a) => a.valueUsd !== null && a.valueUsd >= 0.01);
      const unpriced = enriched.filter((a) => a.valueUsd === null).slice(0, 4);
      data.topAccounts = [...priced.slice(0, 12), ...unpriced];
      data.totalUsd = totalUsd;
    }

    return NextResponse.json({
      source: "live",
      fetchedAt: new Date().toISOString(),
      endpoint: `Solana Mainnet-Beta RPC (${data.kind})`,
      data,
    });
  } catch (err) {
    console.error("[api/solana] lookup failed:", err instanceof Error ? err.message : String(err));
    return NextResponse.json({ error: "Solana lookup failed" }, { status: 500 });
  }
}
