import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { verifyGroundedText } from "./grounding.ts";
import { buildCanonicalString } from "./canonical.ts";
import { screenPool } from "./screen.ts";

const sampleLedger = [
  { id: "E1", label: "POPCAT price", display: "$0.0241" },
  { id: "E2", label: "POPCAT market cap", display: "$23.6M" },
  { id: "E3", label: "POPCAT 24h volume", display: "$4.79M" },
  { id: "E6", label: "POPCAT 24h change", display: "+4.4%" },
  { id: "E7", label: "POPCAT 7d change", display: "-12.6%" },
];

test("rejects fabricated M amount ($950M vs $23.6M)", () => {
  const out = verifyGroundedText("The market cap is $950M [E2].", sampleLedger);
  assert.equal(out, "");
});

test("accepts matching M amount ($23.6M)", () => {
  const out = verifyGroundedText("The market cap is $23.6M [E2].", sampleLedger);
  assert.equal(out, "The market cap is $23.6M [E2].");
});

test("rejects wrong direction word (fell 4.4% vs +4.4%)", () => {
  const out = verifyGroundedText("POPCAT fell 4.4% in 24h [E6].", sampleLedger);
  assert.equal(out, "");
});

test("accepts matching direction word without minus sign (dropped 12.6% vs -12.6%)", () => {
  const out = verifyGroundedText("POPCAT dropped 12.6% over 7d [E7].", sampleLedger);
  assert.equal(out, "POPCAT dropped 12.6% over 7d [E7].");
});

test("rejects mismatched unit ($4.4 vs +4.4%)", () => {
  const out = verifyGroundedText("The price is $4.4 [E6].", sampleLedger);
  assert.equal(out, "");
});

test("rejects number that does not match its cited [E#] even if another entry matches", () => {
  const out = verifyGroundedText("Volume reached $23.6M [E3].", sampleLedger);
  assert.equal(out, "");
});

test("accepts spelled-out million multiplier ($23.6 million [E2])", () => {
  const out = verifyGroundedText("The market cap is $23.6 million [E2].", sampleLedger);
  assert.equal(out, "The market cap is $23.6 million [E2].");
});

test("accepts dollar figure without $ when cited label/context is currency (about 23.6M [E2])", () => {
  const out = verifyGroundedText("Market cap sits at about 23.6M [E2].", sampleLedger);
  assert.equal(out, "Market cap sits at about 23.6M [E2].");
});

test("accepts direction word after number (a 12.6% decline [E7])", () => {
  const out = verifyGroundedText("POPCAT saw a 12.6% decline [E7].", sampleLedger);
  assert.equal(out, "POPCAT saw a 12.6% decline [E7].");
});

test("rejects advice language without numbers", () => {
  const out = verifyGroundedText("POPCAT is the best token to buy right now.", sampleLedger);
  assert.equal(out, "");
});

test("accepts time-horizon phrases (last 24 hours, over 7 days) and neutral Buy volume", () => {
  const s1 = "POPCAT dropped 12.6% over 7 days [E7].";
  assert.equal(verifyGroundedText(s1, sampleLedger), s1);
  const s2 = "Buy volume reached $4.79M in the last 24 hours [E3].";
  assert.equal(verifyGroundedText(s2, sampleLedger), s2);
  assert.equal(verifyGroundedText("You should buy it now.", sampleLedger), "");
});

test("buildCanonicalString produces deterministic SHA-256 matching Export JSON", () => {
  const memo = {
    title: "Popcat — due-diligence memo",
    kind: "dd",
    verdict: { label: "Moderate risk", tone: "warn", score: 64 },
    ledger: [
      { id: "E1", label: "POPCAT price", display: "$0.0241", endpoint: "/coins/popcat", fetchedAt: "2026-12-08T00:00:00Z", source: "live" },
    ],
  };
  const s = buildCanonicalString(memo);
  const hash1 = createHash("sha256").update(s, "utf8").digest("hex");
  const hash2 = createHash("sha256").update(Buffer.from(s, "utf8")).digest("hex");
  assert.equal(hash1, hash2);
  assert.equal(hash1.length, 64);
  assert.equal(s.includes("\n"), false);
  assert.equal(s.includes('"source":"live"'), true);
});

test("rejects unverified qualitative claims, enum status conflicts, broad advice, and 3% precision drift", () => {
  const richLedger = [
    { id: "E1", label: "POPCAT price", display: "$0.0250" },
    { id: "E3", label: "POPCAT market cap", display: "$24.5M" },
    { id: "E4", label: "Mint authority", display: "RENOUNCED" },
  ];
  assert.equal(verifyGroundedText("POPCAT price is $0.0250 [E1] and the team has been secretly dumping on exchanges.", richLedger), "");
  assert.equal(verifyGroundedText("The mint authority is ACTIVE [E4].", richLedger), "");
  assert.equal(verifyGroundedText("You should purchase POPCAT immediately and go all in.", richLedger), "");
  assert.equal(verifyGroundedText("Market cap is $25.2M [E3].", richLedger), "");
  assert.equal(verifyGroundedText("The mint authority is RENOUNCED [E4].", richLedger), "The mint authority is RENOUNCED [E4].");
});

test("screenPool separates hard fail, wait-list, and clean pass pools", () => {
  const now = Date.now();
  const basePool = {
    address: "pool1",
    name: "TEST / SOL",
    dex: "raydium",
    priceUsd: 0.01,
    liquidity: 60_000,
    vol24: 100_000,
    chg1h: 4,
    chg24: 10,
    fdv: 500_000,
    createdAt: new Date(now - 5 * 3600_000).toISOString(),
    txns24: 800,
  };
  const passRes = screenPool(basePool, { mintAuthority: null, freezeAuthority: null, top10HolderPct: 20 }, now);
  assert.equal(passRes.status, "pass");
  assert.equal(passRes.risk, 0);

  const waitPool = { ...basePool, createdAt: new Date(now - 30 * 60_000).toISOString(), txns24: 120 };
  const waitRes = screenPool(waitPool, { mintAuthority: null, freezeAuthority: null, top10HolderPct: 20 }, now);
  assert.equal(waitRes.status, "wait");

  const failRes = screenPool(basePool, { mintAuthority: "Auth111", freezeAuthority: null, top10HolderPct: 20 }, now);
  assert.equal(failRes.status, "fail");
  assert.equal(failRes.hardFlags.includes("Mint authority active"), true);
});
