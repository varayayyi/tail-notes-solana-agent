import { PublicKey } from "@solana/web3.js";

export const BURN_ADDRESSES = new Set([
  "11111111111111111111111111111111",
  "1nc1nerator11111111111111111111111111111111",
]);

const LP_LABEL_RE = /\b(lp|pool|vault|bonding|raydium|orca|meteora|pump|burn|amm)\b/i;

export type RawHolderInput = {
  address: string;
  label?: string | null;
  amount: number;
  pct: number;
};

export type ExcludedHolder = {
  address: string;
  reason: string;
  pct: number;
};

export type ComputedHoldersResult = {
  top10ExLpPct: number;
  top10RawPct: number;
  poolSupplyPct: number;
  kept: RawHolderInput[];
  excluded: ExcludedHolder[];
  largeUnlabeledPct: number | null;
  programOwnedPct: number | null;
};

function isOffCurvePda(addr: string): boolean {
  try {
    return !PublicKey.isOnCurve(new PublicKey(addr).toBytes());
  } catch {
    return false;
  }
}

/** Excludes known LP vaults, pool addresses, burn addresses, and LP-labeled accounts; flags other large PDAs rather than hiding them. */
export function computeTop10Holders(
  holders: RawHolderInput[],
  poolAddresses: Iterable<string> = []
): ComputedHoldersResult {
  const poolSet = new Set(Array.from(poolAddresses).map((a) => a.trim()).filter(Boolean));
  const kept: RawHolderInput[] = [];
  const excluded: ExcludedHolder[] = [];
  let top10RawPct = 0;
  let maxProgramPdaPct = 0;

  for (const h of holders.slice(0, 10)) {
    const pct = Number.isFinite(h.pct) ? h.pct : 0;
    top10RawPct += pct;
    const addr = h.address.trim();
    const label = (h.label ?? "").trim();

    let reason: string | null = null;
    if (BURN_ADDRESSES.has(addr)) {
      reason = "burn address";
    } else if (poolSet.has(addr)) {
      reason = "pool address";
    } else if (label && LP_LABEL_RE.test(label)) {
      reason = `label:${label}`;
    }

    if (reason) {
      excluded.push({ address: addr, reason, pct });
    } else {
      if (isOffCurvePda(addr) && pct > 20) {
        maxProgramPdaPct = Math.max(maxProgramPdaPct, pct);
      }
      kept.push({ ...h, address: addr, pct });
    }
  }

  const top10ExLpPct = Math.min(100, kept.reduce((acc, h) => acc + h.pct, 0));
  const poolSupplyPct = Math.min(
    100,
    excluded
      .filter((e) => e.reason === "pool address" || e.reason.startsWith("label:"))
      .reduce((acc, e) => acc + e.pct, 0)
  );
  const maxUnlabeled = kept
    .filter((h) => !h.label && h.pct > 30)
    .reduce((max, h) => Math.max(max, h.pct), 0);

  return {
    top10ExLpPct,
    top10RawPct: Math.min(100, top10RawPct),
    poolSupplyPct,
    kept,
    excluded,
    largeUnlabeledPct: maxUnlabeled > 0 ? maxUnlabeled : null,
    programOwnedPct: maxProgramPdaPct > 0 ? maxProgramPdaPct : null,
  };
}
