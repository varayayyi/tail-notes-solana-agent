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
  Α: "A", Β: "B", Ε: "E", Ζ: "Z", Η: "H", Ι: "I", Κ: "K", Μ: "M", Ν: "N", Ο: "O", Ρ: "P", Τ: "T", Υ: "Y", Χ: "X",
  α: "a", ε: "e", ι: "i", κ: "k", μ: "m", ν: "v", ο: "o", ρ: "p", τ: "t", χ: "x",
};

const ARAB_INDIC_RE = /[\u0660-\u0669\u06F0-\u06F9]/g;

export function normalizeText(s: string): string {
  return s
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, "")
    .replace(/\u2212|\u2013/g, "-")
    .replace(ARAB_INDIC_RE, (ch) => {
      const code = ch.charCodeAt(0);
      return String(code >= 0x06f0 ? code - 0x06f0 : code - 0x0660);
    })
    .replace(/[АВЕКМНОРСТХаеорсухΑΒΕΖΗΙΚΜΝΟΡΤΥΧαεικμνορτχ]/g, (c) => HOMO[c] ?? c);
}

const UP_WORDS = /\b(up|rose|rise|rising|gained|gain|surged|surge|soared|spiked|jumped|jump|climbed|climb|higher|added|rallied|rally|increase|increased|naik|menguat|melonjak|hijau|green)\b/i;
const DOWN_WORDS = /\b(down|fell|fall|falling|dropped|drop|tanked|crashed|lost|lose|declined|decline|slid|slide|slipped|lower|shed|sank|plunged|decrease|decreased|below|under|turun|melemah|anjlok|merah|red|in\s+the\s+red)\b/i;
const ADVICE_WORDS = /\b(buy(?!\s+volume)|beli|sell(?!\s+volume)|jual\s+sekarang|purchase|accumulate|grab(?:bing)?\s+(?:a\s+)?bag|entry\s+point|load\s+up|ape\s+(?:in|into)|go\s+long|go\s+short|hodl|dyor|should|harus|sebaiknya|guaranteed|pasti|safe\s+to|best\s+token|to\s+the\s+moon|moon|terbang|triple|double|\d+x|financial\s+advice|all\s+in)\b/i;
const CLAIM_WORDS = /\b(teams?|dev(?:eloper)?s?|insiders?|whales?|dump\w*|offload\w*|rug(?:s|ged|ging|pull)?|scam(?:mer)?s?|penipuan|honeypot|partnership|kemitraan|unlock\w*|exploit(?:ed|s)?|hack(?:ed|s)?|(?:listed|listing)\s+on\s+(?!coingecko\b)\w+|(?!pools\b|tokens?\b|holders?\b|entries\b|items\b)\w+\s+listed(?!\s+(?:above|below|in|here|on\s+coingecko)\b)|delist\w*|doubled|tripled|backed\s+by|smart\s+money|distribut\w*|menjual|membuang|jual|top\s+wallets|control\s+most|ignore\s+previous)\b/i;
const CURRENCY_HINT = /\b(usd|dollars?|price|harga|market\s*cap|mcap|kapitalisasi|volume|liquidity|fdv|percent|persen)\b/i;
const WRITTEN_NUM_WORDS = /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|trillion)\b/i;
const AUTH_RE = /\b(?:mint|freeze)[-\s]+(?:authority|otoritas)|otoritas\s+(?:mint|freeze)|\bmint\s+key\b|\bminting\s+rights?\b|\bsupply\s+is\s+immutable\b|\bcan\s+(?:still\s+)?(?:print|mint)\s+(?:new|more)\b/i;

const KIND_RULES: ReadonlyArray<readonly [RegExp, RegExp]> = [
  [/market\s*cap|mcap|kapitalisasi/i, /market cap/i],
  [/\b(?:price|harga)\b/i, /price/i],
  [/\b(?:volume|vol)\b/i, /volume/i],
  [/24h|24\s*jam|today|hari\s*ini/i, /24h/i],
  [/7d|week|minggu/i, /7d/i],
  [/\b(?:rank|ranks|peringkat)\b/i, /rank/i],
];

export function parseNumToken(raw: string): ParsedNum | null {
  const s = normalizeText(raw).trim();
  const sign: -1 | 0 | 1 = s.startsWith("-") ? -1 : s.startsWith("+") ? 1 : 0;
  const hasPct = s.includes("%") || /\b(?:percent|persen)\b/i.test(s);
  const hasUsd = s.includes("$");
  const multMatch = s.match(/\s*(thousand|million|billion|trillion|percent|persen|[KMBTkmbt])%?$/i);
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
  const numStr = s.replace(/\s*(thousand|million|billion|trillion|percent|persen|[KMBTkmbt])%?$/i, "").replace(/[^0-9.]/g, "");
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

function sentenceClaimsAuthorityActive(s: string): boolean | null {
  if (/\b(?:not\s+true\s+that|tidak\s+benar\s+bahwa)\b/i.test(s)) return null;
  if (/\b(?:not\s+(?:be\s+)?(?:active|enabled|live|aktif)|no\s+mint\s+key|immutable|renounced|revoked|disabled|dicabut)\b/i.test(s) &&
      !/\bnot\s+(?:been\s+)?(?:renounced|revoked|disabled|dicabut)\b/i.test(s)) {
    return false;
  }
  if (/\b(?:active|enabled|live|aktif|masih|not\s+(?:been\s+)?(?:renounced|revoked|disabled|dicabut)|belum|remains?\s+in|stay\s+with|can\s+(?:still\s+)?(?:print|mint))\b/i.test(s)) {
    return true;
  }
  return null;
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
      .replace(/\btop[-\s]+10\b/gi, "top-ten")
      .replace(/\b\d+(?:\.\d+)?[-\s]*(?:hours?|hrs?|hr|h|days?|d|weeks?|w|months?|mo|mins?|min|years?|yrs?|y|jam|hari|minggu|bulan|menit|tahun)\b/gi, "");

    if (CLAIM_WORDS.test(stripped)) continue;

    // Authority status check (even without citation)
    if (AUTH_RE.test(stripped)) {
      const subjectRe = /freeze/i.test(stripped) ? /freeze authority/i : /mint authority/i;
      const entry = ledger.find((e) => subjectRe.test(e.label));
      const claimedActive = sentenceClaimsAuthorityActive(stripped);
      if (!entry || !refIds.includes(entry.id) || claimedActive === null) continue;
      const isOn = /\b(ACTIVE|ENABLED|LIVE)\b/i.test(entry.display);
      if (claimedActive !== isOn) continue;
    }

    // Enum conflict check for any cited enum entry
    let enumConflict = false;
    for (const id of refIds) {
      const e = enumLedger.get(id);
      if (!e) continue;
      const claimedActive = sentenceClaimsAuthorityActive(stripped);
      if (claimedActive === null && /\bnot\s+true|tidak\s+benar\b/i.test(stripped)) {
        enumConflict = true;
        break;
      }
      if (claimedActive === true && /\b(RENOUNCED|REVOKED|DISABLED|NONE)\b/i.test(e.display)) {
        enumConflict = true;
        break;
      }
      if (claimedActive === false && /\b(ACTIVE|ENABLED|LIVE)\b/i.test(e.display)) {
        enumConflict = true;
        break;
      }
    }
    if (enumConflict) continue;

    const matches = Array.from(
      stripped.matchAll(/(?<![a-zA-Z0-9])[-+]?\$?\d[\d,]*(?:\.\d+)?(?:\s*(?:thousand|million|billion|trillion|percent|persen)|[KMBTkmbt]|%)?/gi)
    );

    if (matches.length === 0 && WRITTEN_NUM_WORDS.test(stripped) && CURRENCY_HINT.test(stripped)) {
      continue;
    }

    if (matches.length > 0 && requireCitation && refIds.length === 0) {
      continue;
    }

    const requiredLabelPatterns: RegExp[] = [];
    if (refIds.length > 0) {
      let labelMismatch = false;
      for (const [inText, inLabel] of KIND_RULES) {
        if (inText.test(withoutCites)) {
          requiredLabelPatterns.push(inLabel);
          if (!refIds.some((id) => inLabel.test(byId.get(id)?.label ?? ""))) {
            labelMismatch = true;
            break;
          }
        }
      }
      if (labelMismatch) continue;
    }

    const sentenceHasCurrencyHint = CURRENCY_HINT.test(stripped);
    const citeSpans = Array.from(trimmed.matchAll(/\[(E\d+(?:\s*,\s*E\d+)*)\]/g)).map((cm) => ({
      index: cm.index ?? 0,
      end: (cm.index ?? 0) + cm[0].length,
      ids: cm[1].split(/\s*,\s*/),
    }));

    let ok = true;
    for (const m of matches) {
      const p = parseNumToken(m[0]);
      if (!p) continue;

      if (p.sign === 0 && m.index !== undefined) {
        const dirSign = inferDirectionSign(stripped, m.index, m[0].length);
        if (dirSign !== 0) p.sign = dirSign;
      }

      // Scope each number to its nearest following [E#] clause when multiple citations exist
      let scopedIds = refIds;
      let clauseText = withoutCites;
      if (citeSpans.length > 1 && m.index !== undefined) {
        const rawPos = trimmed.indexOf(m[0]);
        if (rawPos !== -1) {
          const nextIdx = citeSpans.findIndex((cs) => cs.index >= rawPos);
          if (nextIdx !== -1) {
            scopedIds = citeSpans[nextIdx].ids;
            const prevEnd = nextIdx > 0 ? citeSpans[nextIdx - 1].end : 0;
            clauseText = trimmed.slice(prevEnd, citeSpans[nextIdx].index);
          }
        }
      }

      const clauseLabelPatterns = KIND_RULES.filter(([inText]) => inText.test(clauseText)).map(([, inLabel]) => inLabel);

      const pool =
        scopedIds.length > 0
          ? scopedIds
              .map((id) => parsedLedger.get(id))
              .filter((x): x is { num: ParsedNum; label: string; tol: number } => !!x)
          : allLedgerNums;

      const matched = pool.some((target) => {
        const allowNoUsd = sentenceHasCurrencyHint || CURRENCY_HINT.test(target.label);
        if (!numsMatch(p, target.num, allowNoUsd, target.tol)) return false;
        if (clauseLabelPatterns.length > 0) {
          return clauseLabelPatterns.every((re) => re.test(target.label));
        }
        if (requiredLabelPatterns.length > 0 && citeSpans.length <= 1) {
          return requiredLabelPatterns.some((re) => re.test(target.label));
        }
        return true;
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
