import type { LedgerEntry } from "./types";

export type ParsedNum = {
  val: number;
  sign: -1 | 0 | 1;
  hasPct: boolean;
  hasUsd: boolean;
};

const UP_WORDS = /\b(up|rose|gained|gain|surged|surge|jumped|jump|climbed|climb|higher|added|rallied|rally)\b/i;
const DOWN_WORDS = /\b(down|fell|fall|dropped|drop|lost|lose|declined|decline|slid|slide|lower|shed|sank|plunged)\b/i;

export function parseNumToken(raw: string): ParsedNum | null {
  const s = raw.trim();
  const sign: -1 | 0 | 1 = s.startsWith("-") ? -1 : s.startsWith("+") ? 1 : 0;
  const hasPct = s.includes("%");
  const hasUsd = s.includes("$");
  const multMatch = s.match(/([KMBTkmbt])%?$/);
  const multChar = multMatch?.[1]?.toUpperCase();
  const mult =
    multChar === "K" ? 1e3 : multChar === "M" ? 1e6 : multChar === "B" ? 1e9 : multChar === "T" ? 1e12 : 1;
  const numStr = s.replace(/[^0-9.]/g, "");
  if (!numStr) return null;
  const base = Number(numStr);
  if (!Number.isFinite(base)) return null;
  return { val: base * mult, sign, hasPct, hasUsd };
}

export function numsMatch(a: ParsedNum, b: ParsedNum): boolean {
  // Unit compatibility: percent must match percent, dollar must match dollar
  if (a.hasPct !== b.hasPct) return false;
  if (a.hasUsd !== b.hasUsd) return false;

  // Sign compatibility
  if (b.sign === -1 && a.sign !== -1) return false;
  if (a.sign === -1 && b.sign !== -1) return false;
  if (b.sign === 1 && a.sign === -1) return false;

  if (a.val === 0 && b.val === 0) return true;
  const max = Math.max(Math.abs(a.val), Math.abs(b.val));
  return Math.abs(a.val - b.val) / max <= 0.03;
}

function inferDirectionSign(sentence: string, index: number): -1 | 0 | 1 {
  const window = sentence.slice(Math.max(0, index - 32), index);
  const hasUp = UP_WORDS.test(window);
  const hasDown = DOWN_WORDS.test(window);
  if (hasDown && !hasUp) return -1;
  if (hasUp && !hasDown) return 1;
  return 0;
}

export function verifyGroundedText(
  text: string,
  ledger: Pick<LedgerEntry, "id" | "display">[],
  requireCitation = true
): string {
  const parsedLedger = new Map<string, ParsedNum>();
  const allLedgerNums: ParsedNum[] = [];
  for (const e of ledger) {
    const p = parseNumToken(e.display);
    if (p) {
      parsedLedger.set(e.id, p);
      allLedgerNums.push(p);
    }
  }

  const sentences = text.split(/(?<=[.!?])\s+/);
  const kept: string[] = [];

  for (const sentence of sentences) {
    const refIds = Array.from(sentence.matchAll(/\[(E\d+(?:\s*,\s*E\d+)*)\]/g)).flatMap((m) =>
      m[1].split(/\s*,\s*/)
    );

    // Strip citations and ONLY lowercase time-unit durations (never uppercase M/B/T/K)
    const stripped = sentence
      .replace(/\[E\d+(?:\s*,\s*E\d+)*\]/g, "")
      .replace(/\b\d+(?:\.\d+)?\s*(?:h|hr|hrs|d|w|mo|min|mins|y|yr|yrs)\b/g, "");

    const matches = Array.from(stripped.matchAll(/[-+]?\$?\d[\d,]*(?:\.\d+)?(?:[KMBTkmbt]|%)?/g));
    if (matches.length > 0 && requireCitation && refIds.length === 0) {
      continue;
    }

    let ok = true;
    for (const m of matches) {
      const p = parseNumToken(m[0]);
      if (!p) continue;

      if (p.sign === 0 && m.index !== undefined) {
        const dirSign = inferDirectionSign(stripped, m.index);
        if (dirSign !== 0) p.sign = dirSign;
      }

      const pool =
        refIds.length > 0
          ? refIds.map((id) => parsedLedger.get(id)).filter((x): x is ParsedNum => !!x)
          : allLedgerNums;

      const matched = pool.some((target) => numsMatch(p, target));
      if (!matched) {
        ok = false;
        break;
      }
    }
    if (ok && sentence.trim()) kept.push(sentence.trim());
  }

  return kept.join(" ");
}
