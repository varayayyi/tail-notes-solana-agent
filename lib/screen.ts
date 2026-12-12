import type { Envelope, Pool } from "./types";

export type MintScreenInput = {
  mintAuthority: string | null;
  freezeAuthority: string | null;
  top10HolderPct: number | null;
  poolSupplyPct?: number | null;
  largeUnlabeledPct?: number | null;
  programOwnedPct?: number | null;
  excludedCount?: number;
  holdersSource?: "coingecko-pro" | "solana-rpc" | "unavailable";
};

export type PoolScreenResult = {
  status: "pass" | "wait" | "fail";
  hardFlags: string[];
  softFlags: string[];
  waitFlags: string[];
  allFlags: string[];
  risk: number;
};

/** Screens a Solana DEX pool using on-chain mint security, liquidity, age, and activity rules. */
export function screenPool(p: Pool, mint?: MintScreenInput | null, nowMs = Date.now()): PoolScreenResult {
  const hardFlags: string[] = [];
  const softFlags: string[] = [];
  const waitFlags: string[] = [];

  if (!mint) waitFlags.push("Mint security unchecked");
  if (mint?.mintAuthority) hardFlags.push("Mint authority active");
  if (mint?.freezeAuthority) hardFlags.push("Freeze authority active");
  if (mint?.top10HolderPct != null && mint.top10HolderPct > 60) {
    if (mint.top10HolderPct >= 95 && (mint.excludedCount ?? 0) === 0) {
      waitFlags.push(`Top-10 ${mint.top10HolderPct.toFixed(0)}% unverified (possible undetected vault)`);
    } else if (mint.holdersSource === "coingecko-pro") {
      hardFlags.push(`Top-10 holders (excl. LP/burn) ${mint.top10HolderPct.toFixed(0)}%`);
    } else {
      softFlags.push(`Top-10 (RPC, excl. known pools) ${mint.top10HolderPct.toFixed(0)}% — unverified`);
    }
  }
  if (mint?.poolSupplyPct != null) {
    if (mint.poolSupplyPct >= 90) softFlags.push(`${mint.poolSupplyPct.toFixed(0)}% of supply sits in the pool (fair-launch/LP)`);
    else if (mint.poolSupplyPct >= 50) softFlags.push(`${mint.poolSupplyPct.toFixed(0)}% of supply sits in the pool`);
  }
  if (mint?.largeUnlabeledPct != null && mint.largeUnlabeledPct > 30) {
    softFlags.push(`Large unlabeled holder (${mint.largeUnlabeledPct.toFixed(0)}%)`);
  }
  if (mint?.programOwnedPct != null && mint.programOwnedPct > 20) {
    softFlags.push(`Program-owned holder (${mint.programOwnedPct.toFixed(0)}%)`);
  }

  if (p.liquidity < 5_000) hardFlags.push("Liquidity < $5K");
  else if (p.liquidity < 25_000) softFlags.push("Thin liquidity (<$25K)");
  if (p.liquidity > 1_000_000 && p.txns24 < 300) {
    hardFlags.push("Liquidity implausible vs activity");
  } else if (p.vol24 > 0 && p.liquidity / p.vol24 > 200) {
    softFlags.push("Dormant liquidity (low turnover)");
  }
  if (p.liquidity > 0 && p.vol24 / p.liquidity > 20) softFlags.push("Churn > 20× liquidity");
  if (Math.abs(p.chg1h) > 25) softFlags.push("Violent 1h move");
  if (p.fdv && p.liquidity > 0 && p.fdv / p.liquidity > 100) softFlags.push("FDV ≫ liquidity");

  const ageMin = (nowMs - new Date(p.createdAt).getTime()) / 60_000;
  if (Number.isFinite(ageMin) && ageMin < 120) waitFlags.push("New (<2h old) — wait");
  if (p.txns24 < 300) waitFlags.push("Low activity (<300 txns) — wait");

  const status: "pass" | "wait" | "fail" =
    hardFlags.length > 0 ? "fail" : waitFlags.length > 0 || softFlags.length > 0 ? "wait" : "pass";

  const risk =
    hardFlags.length * 40 +
    softFlags.length * 15 +
    waitFlags.length * 5 +
    (mint ? 0 : 15);

  return {
    status,
    hardFlags,
    softFlags,
    waitFlags,
    allFlags: [...hardFlags, ...softFlags, ...waitFlags],
    risk,
  };
}

/** Selects up to 6 live graduated pools and 6 live new pools, rejecting sample envelopes. */
export function selectBriefPools(gradEnv: Envelope<Pool[]>, newEnv: Envelope<Pool[]>) {
  const gradLive = gradEnv.source === "live" ? gradEnv.data.slice(0, 6) : [];
  const newLive = newEnv.source === "live" ? newEnv.data.slice(0, 6) : [];
  const endpoints = [
    ...(gradEnv.source === "live" ? [gradEnv.endpoint] : []),
    ...(newEnv.source === "live" ? [newEnv.endpoint] : []),
  ];
  const seen = new Set<string>();
  const combined: Pool[] = [];
  for (const p of [...gradLive, ...newLive]) {
    if (!seen.has(p.address)) {
      seen.add(p.address);
      combined.push(p);
    }
  }
  return { pools: combined.slice(0, 12), endpoints };
}
