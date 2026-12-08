import type { LedgerEntry } from "./types";

export type ParsedNum = {
  val: number;
  sign: -1 | 0 | 1;
  hasPct: boolean;
  hasUsd: boolean;
};

const UP_WORDS = /\b(up|rose|rise|rising|gained|gain|surged|surge|jumped|jump|climbed|climb|higher|added|rallied|rally|increase|increased)\b/i;
const DOWN_WORDS = /\b(down|fell|fall|falling|dropped|drop|lost|lose|declined|decline|slid|slide|lower|shed|sank|plunged|decrease|decreased)\b/i;
const ADVICE_WORDS = /\b(buy\s+(?:it|now|the\s+dip|more|this|today)|sell\s+(?:it|now|everything|this|today)|invest|guaranteed|safe to|best token|to the moon|moon)\b/i;
const CURRENCY_HINT = /\b(usd|dollars?|price|market\s*cap|mcap|volume|liquidity|fdv)\b/i;

export function parseNumToken(raw: string): ParsedNum | null {
  const s = raw.trim();
  const sign: -1 | 0 | 1 = s.startsWith("-") ? -1 : s.startsWith("+") ? 1 : 0;
  const hasPct = s.includes("%");
  const hasUsd = s.includes("$");
  const multMatch = s.match(/\s*(thousand|million|billion|trillion|[KMBTkmbt])%?$/i);
  const multRaw = multMatch?.[1]?.toLowerCase();
  const mult =
    multRaw === "k" || multRaw === "thousand"
      ? 1e3
      : multRaw === "m" || multRaw === "million"
      ? 1e6
      : multRaw === "b" || multRaw === "billion"
      ? 1e9
      : multRaw === "t" || multRaw === "trillion"
      ? 1e12
      : 1;
  const numStr = s.replace(/\s*(thousand|million|billion|trillion|[KMBTkmbt])%?$/i, "").replace(/[^0-9.]/g, "");
  if (!numStr) return null;
  const base = Number(numStr);
  if (!Number.isFinite(base)) return null;
  return { val: base * mult, sign, hasPct, hasUsd };
}

export function numsMatch(a: ParsedNum, b: ParsedNum, allowMissingUsd = false): boolean {
  if (a.hasPct !== b.hasPct) return false;
  if (a.hasUsd !== b.hasUsd) {
    if (!(allowMissingUsd && b.hasUsd && !a.hasUsd && !a.hasPct)) return false;
  }

  if (b.sign === -1 && a.sign !== -1) return false;
  if (a.sign === -1 && b.sign !== -1) return false;
  if (b.sign === 1 && a.sign === -1) return false;

  if (a.val === 0 && b.val === 0) return true;
  const max = Math.max(Math.abs(a.val), Math.abs(b.val));
  return Math.abs(a.val - b.val) / max <= 0.03;
}

function inferDirectionSign(sentence: string, index: number, matchLen: number): -1 | 0 | 1 {
  const before = sentence.slice(Math.max(0, index - 32), index);
  const after = sentence.slice(index + matchLen, Math.min(sentence.length, index + matchLen + 24));
  const window = `${before} ${after}`;
  const hasUp = UP_WORDS.test(window);
  const hasDown = DOWN_WORDS.test(window);
  if (hasDown && !hasUp) return -1;
  if (hasUp && !hasDown) return 1;
  return 0;
}

export function verifyGroundedText(
  text: string,
  ledger: Pick<LedgerEntry, "id" | "display" | "label">[],
  requireCitation = true
): string {
  const parsedLedger = new Map<string, { num: ParsedNum; label: string }>();
  const allLedgerNums: Array<{ num: ParsedNum; label: string }> = [];
  for (const e of ledger) {
    const p = parseNumToken(e.display);
    if (p) {
      const item = { num: p, label: e.label || "" };
      parsedLedger.set(e.id, item);
      allLedgerNums.push(item);
    }
  }

  const sentences = text.split(/(?<=[.!?])\s+/);
  const kept: string[] = [];

  for (const sentence of sentences) {
    if (ADVICE_WORDS.test(sentence)) continue;

    const refIds = Array.from(sentence.matchAll(/\[(E\d+(?:\s*,\s*E\d+)*)\]/g)).flatMap((m) =>
      m[1].split(/\s*,\s*/)
    );

    const stripped = sentence
      .replace(/\[E\d+(?:\s*,\s*E\d+)*\]/g, "")
      .replace(/\b\d+(?:\.\d+)?\s*(?:hours?|hrs?|hr|h|days?|d|weeks?|w|months?|mo|mins?|min|years?|yrs?|y)\b/gi, "");

    const matches = Array.from(
      stripped.matchAll(/[-+]?\$?\d[\d,]*(?:\.\d+)?(?:\s*(?:thousand|million|billion|trillion)|[KMBTkmbt]|%)?/gi)
    );
    if (matches.length > 0 && requireCitation && refIds.length === 0) {
      continue;
    }

    const sentenceHasCurrencyHint = CURRENCY_HINT.test(stripped);

    let ok = true;
    for (const m of matches) {
      const p = parseNumToken(m[0]);
      if (!p) continue;

      if (p.sign === 0 && m.index !== undefined) {
        const dirSign = inferDirectionSign(stripped, m.index, m[0].length);
        if (dirSign !== 0) p.sign = dirSign;
      }

      const pool =
        refIds.length > 0
          ? refIds
              .map((id) => parsedLedger.get(id))
              .filter((x): x is { num: ParsedNum; label: string } => !!x)
          : allLedgerNums;

      const matched = pool.some((target) => {
        const allowNoUsd = sentenceHasCurrencyHint || CURRENCY_HINT.test(target.label);
        return numsMatch(p, target.num, allowNoUsd);
      });
      if (!matched) {
        ok = false;
        break;
      }
    }
    if (ok && sentence.trim()) kept.push(sentence.trim());
  }

  return kept.join(" ");
}
