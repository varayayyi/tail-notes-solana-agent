import test from "node:test";
import assert from "node:assert/strict";
import { verifyGroundedText } from "./grounding.ts";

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
