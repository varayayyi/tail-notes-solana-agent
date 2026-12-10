import type { LedgerEntry } from "./types";

export type ParsedNum = {
  val: number;
  sign: -1 | 0 | 1;
  hasPct: boolean;
  hasUsd: boolean;
};

const HOMO: Record<string, string> = {
  А: "A", В: "B", Е: "E", К: "K", М: "M", Н: "H", О: "O", Р: "P", С: "C", Т: "T", Х: "X",
  а: "a", е: "e", о: "o", р: "p", с: "c", у: "y", х: "x",
};

export function normalizeText(s: string): string {
  return s
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, "")
    .replace(/[АВЕКМНОРСТХаеорсух]/g, (c) => HOMO[c] ?? c);
}

const UP_WORDS = /\b(up|rose|rise|rising|gained|gain|surged|surge|jumped|jump|climbed|climb|higher|added|rallied|rally|increase|increased|naik|menguat|melonjak|hijau|green)\b/i;
const DOWN_WORDS = /\b(down|fell|fall|falling|dropped|drop|lost|lose|declined|decline|slid|slide|lower|shed|sank|plunged|decrease|decreased|turun|melemah|anjlok|merah|red|in\s+the\s+red)\b/i;
const ADVICE_WORDS = /\b(buy(?!\s+volume)|beli|sell(?!\s+volume)|jual\s+sekarang|purchase|accumulate|grab(?:bing)?\s+(?:a\s+)?bag|entry\s+point|load\s+up|ape\s+(?:in|into)|go\s+long|go\s+short|hodl|dyor|should|harus|sebaiknya|guaranteed|pasti|safe\s+to|best\s+token|to\s+the\s+moon|moon|terbang|triple|double|\d+x|financial\s+advice|all\s+in)\b/i;
const CLAIM_WORDS = /\b(team|tim|dev(?:eloper)?s?|insider|whale|paus|dump\w*|offload\w*|rug\w*|scam|penipuan|honeypot|audit\w*|partnership|kemitraan|unlock\w*|exploit\w*|hack\w*|listed\s+on|listing|smart\s+money|distribut\w*|menjual|membuang|jual|top\s+wallets|control\s+most|ignore\s+previous)\b/i;
const CURRENCY_HINT = /\b(usd|dollars?|price|harga|market\s*cap|mcap|kapitalisasi|volume|liquidity|fdv)\b/i;
const WRITTEN_NUM_WORDS = /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|trillion)\b/i;
const AUTH_RE = /\b(?:mint|freeze)\s+(?:authority|otoritas)|otoritas\s+(?:mint|freeze)/i;

const KIND_RULES: ReadonlyArray<readonly [RegExp, RegExp]> = [
  [/market\s*cap|mcap|kapitalisasi/i, /market cap/i],
  [/\b(?:price|harga)\b/i, /price/i],
  [/24h|24\s*jam|today|hari\s*ini/i, /24h/i],
  [/7d|week|minggu/i, /7d/i],
  [/\b(?:rank|ranks|peringkat)\b/i, /rank/i],
];

export function parseNumToken(raw: string): ParsedNum | null {
  const s = normalizeText(raw).trim();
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

export function numsMatch(a: ParsedNum, b: ParsedNum, allowMissingUsd = false, relTol = 0.005): boolean {
  if (a.hasPct !== b.hasPct) return false;
  if (a.hasUsd !== b.hasUsd) {
    if (!(allowMissingUsd && b.hasUsd && !a.hasUsd && !a.hasPct)) return false;
  }

  if (b.sign === -1 && a.sign !== -1) return false;
  if (a.sign === -1 && b.sign !== -1) return false;
  if (b.sign === 1 && a.sign === -1) return false;

  if (a.val === 0 && b.val === 0) return true;
  const max = Math.max(Math.abs(a.val), Math.abs(b.val));
  return Math.abs(a.val - b.val) / max <= relTol;
}

function displayRelTol(display: string): number {
  const m = normalizeText(display).match(/(\d[\d,]*)(?:\.(\d+))?/);
  if (!m) return 0.005;
  const base = Number(m[1].replace(/,/g, "") + (m[2] ? `.${m[2]}` : ""));
  const dec = m[2]?.length ?? 0;
  if (!Number.isFinite(base) || base <= 0) return 0.005;
  return Math.max(0.001, Math.min(0.015, (0.55 * Math.pow(10, -dec)) / base));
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
  const parsedLedger = new Map<string, { num: ParsedNum; label: string; tol: number }>();
  const enumLedger = new Map<string, { label: string; display: string }>();
  const allLedgerNums: Array<{ num: ParsedNum; label: string; tol: number }> = [];
  const byId = new Map<string, Pick<LedgerEntry, "id" | "display" | "label">>();

  for (const e of ledger) {
    byId.set(e.id, e);
    const p = parseNumToken(e.display);
    if (p) {
      const item = { num: p, label: e.label || "", tol: displayRelTol(e.display) };
      parsedLedger.set(e.id, item);
      allLedgerNums.push(item);
    } else {
      enumLedger.set(e.id, { label: e.label || "", display: e.display || "" });
    }
  }

  const normalized = normalizeText(text);
  const sentences = normalized.split(/(?<=[.!?])\s+|\n+/);
  const kept: string[] = [];

  for (const sentence of sentences) {
    const trimmed = sentence.trim();
    if (!trimmed) continue;
    if (ADVICE_WORDS.test(trimmed)) continue;

    const refIds = Array.from(trimmed.matchAll(/\[(E\d+(?:\s*,\s*E\d+)*)\]/g)).flatMap((m) =>
      m[1].split(/\s*,\s*/)
    );

    const withoutCites = trimmed.replace(/\[E\d+(?:\s*,\s*E\d+)*\]/g, "");
    const stripped = withoutCites
      .replace(/\b\d+(?:\.\d+)?\s*(?:hours?|hrs?|hr|h|days?|d|weeks?|w|months?|mo|mins?|min|years?|yrs?|y)\b/gi, "");

    // Reject unverified qualitative/risk/entity claims (never trust label text as proof)
    if (CLAIM_WORDS.test(stripped)) continue;

    // Authority status check (even without citation)
    if (AUTH_RE.test(stripped)) {
      const subjectRe = /freeze/i.test(stripped) ? /freeze authority/i : /mint authority/i;
      const entry = ledger.find((e) => subjectRe.test(e.label));
      if (!entry || !refIds.includes(entry.id)) continue;
      const saysOn = /\b(active|enabled|live|aktif|masih|not\s+(?:been\s+)?(?:renounced|revoked|disabled)|belum|remains?\s+in)\b/i.test(stripped);
      const isOn = /\b(ACTIVE|ENABLED|LIVE)\b/i.test(entry.display);
      if (saysOn !== isOn) continue;
    }

    // Enum conflict check for any cited enum entry
    let enumConflict = false;
    for (const id of refIds) {
      const e = enumLedger.get(id);
      if (!e) continue;
      const claimsActive = /\b(active|enabled|live|aktif|masih|not\s+(?:been\s+)?(?:renounced|revoked|disabled)|belum)\b/i.test(stripped);
      const claimsRenounced = /\b(renounced|revoked|disabled|none|nonaktif)\b/i.test(stripped) && !/\bnot\s+(?:been\s+)?(?:renounced|revoked|disabled)\b/i.test(stripped);
      if (claimsActive && /\b(RENOUNCED|REVOKED|DISABLED|NONE)\b/i.test(e.display)) {
        enumConflict = true;
        break;
      }
      if (claimsRenounced && /\b(ACTIVE|ENABLED|LIVE)\b/i.test(e.display)) {
        enumConflict = true;
        break;
      }
    }
    if (enumConflict) continue;

    const matches = Array.from(
      stripped.matchAll(/[-+]?\$?\d[\d,]*(?:\.\d+)?(?:\s*(?:thousand|million|billion|trillion)|[KMBTkmbt]|%)?/gi)
    );

    if (matches.length === 0 && WRITTEN_NUM_WORDS.test(stripped) && CURRENCY_HINT.test(stripped)) {
      continue;
    }

    if (matches.length > 0 && requireCitation && refIds.length === 0) {
      continue;
    }

    // When citations exist, verify cited entry labels match the metric mentioned in the sentence
    if (refIds.length > 0) {
      let labelMismatch = false;
      for (const [inText, inLabel] of KIND_RULES) {
        if (inText.test(withoutCites) && !refIds.some((id) => inLabel.test(byId.get(id)?.label ?? ""))) {
          labelMismatch = true;
          break;
        }
      }
      if (labelMismatch) continue;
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
              .filter((x): x is { num: ParsedNum; label: string; tol: number } => !!x)
          : allLedgerNums;

      const matched = pool.some((target) => {
        const allowNoUsd = sentenceHasCurrencyHint || CURRENCY_HINT.test(target.label);
        return numsMatch(p, target.num, allowNoUsd, target.tol);
      });
      if (!matched) {
        ok = false;
        break;
      }
    }
    if (ok) kept.push(trimmed);
  }

  return kept.join(" ");
}
