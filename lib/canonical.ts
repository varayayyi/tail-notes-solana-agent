import type { Memo } from "./types";

/** Builds the exact compact canonical JSON string hashed by Anchor Audit (Devnet) and exported by Export JSON. */
export function buildCanonicalString(m: Pick<Memo, "title" | "kind" | "verdict" | "ledger">): string {
  return JSON.stringify({
    title: m.title,
    kind: m.kind,
    verdict: m.verdict,
    ledger: m.ledger.map((e) => ({
      endpoint: e.endpoint,
      fetchedAt: e.fetchedAt,
      id: e.id,
      label: e.label,
      source: e.source,
      display: e.display,
    })),
  });
}
