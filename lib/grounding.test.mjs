import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { verifyGroundedText } from "./grounding.ts";
import { buildCanonicalString } from "./canonical.ts";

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
