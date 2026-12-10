import type { Pool } from "./types";

export type MintScreenInput = {
  mintAuthority: string | null;
  freezeAuthority: string | null;
  top10HolderPct: number | null;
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
    hardFlags.push(`Top-10 holders ${mint.top10HolderPct.toFixed(0)}%`);
  }

  if (p.liquidity < 5_000) hardFlags.push("Liquidity < $5K");
  else if (p.liquidity < 25_000) softFlags.push("Thin liquidity (<$25K)");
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
