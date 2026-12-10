/**
 * Offline smoke test: no API calls, in-memory database.
 * Seeds the demo facts by hand and checks that the chainer derives
 * the 3-hop conclusion with correct confidence math and a full proof chain.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Store } from "./db.js";
import { Chainer } from "./reason/chainer.js";
import { locateQuote } from "./verify.js";
import type { Rule } from "./types.js";

const store = new Store(":memory:");

// Facts as extraction would store them (confidence 1.0 for simplicity).
const facts: Array<[string, string, string]> = [
  ["velvet antenna", "signed_to", "copper wire records"],
  ["meridian audio group", "acquired", "copper wire records"],
  ["meridian audio group", "based_in", "new orleans"],
  ["velvet antenna", "performs_at", "saturn lounge"],
  ["saturn lounge", "located_in", "lafayette"],
  ["ramona quave", "member_of", "velvet antenna"],
];
for (const [s, r, o] of facts) {
  store.insertFact({
    subject: s,
    relation: r,
    object: o,
    sourceDoc: null,
    evidenceQuote: null,
    spanStart: null,
    spanEnd: null,
    confidence: 1.0,
    extractor: "seed",
  });
}

const rules = JSON.parse(
  readFileSync(new URL("../corpus/sample/rules.json", import.meta.url), "utf8"),
) as Array<Pick<Rule, "name" | "head" | "body" | "confidence">>;
for (const r of rules) {
  store.insertRule({ ...r, origin: "hand", status: "active" });
}

const chainer = new Chainer(store);

// 1. Direct fact lookup.
{
  const answers = chainer.query({
    subject: "velvet antenna",
    relation: "signed_to",
    object: "?label",
  });
  const labels = answers.map((a) => a.bindings["?label"]);
  assert.ok(labels.includes("copper wire records"), "direct fact");
  // Via roster_follows_acquisition: also signed to the acquirer.
  assert.ok(labels.includes("meridian audio group"), "1-hop rule inference");
}

// 2. Multi-hop: where is velvet antenna based? Requires chaining two rules.
{
  const answers = chainer.query({
    subject: "velvet antenna",
    relation: "based_in",
    object: "?city",
  });
  const hit = answers.find((a) => a.bindings["?city"] === "new orleans");
  assert.ok(hit, "3-hop inference: velvet antenna based_in new orleans");
  // confidence: artist_scene_city (0.7) * roster_follows_acquisition (0.9) * 1.0 facts = 0.63
  assert.ok(
    Math.abs(hit.proof.confidence - 0.63) < 1e-9,
    `confidence propagation, got ${hit.proof.confidence}`,
  );
  assert.ok(hit.proof.rule, "answer carries a proof tree rooted in a rule");
}

// 3. Member-of chaining: ramona performed in lafayette.
{
  const answers = chainer.query({
    subject: "ramona quave",
    relation: "performed_in",
    object: "?city",
  });
  assert.ok(
    answers.some((a) => a.bindings["?city"] === "lafayette"),
    "member_performed_in chain",
  );
}

// 4. No proof → no answer (the system doesn't guess).
{
  const answers = chainer.query({
    subject: "hollow palms",
    relation: "performed_in",
    object: "?city",
  });
  assert.equal(answers.length, 0, "unprovable goal returns nothing");
}

// 5. Alias resolution merges entities at query time.
{
  store.addAlias("the antenna", "velvet antenna");
  const answers = chainer.query({
    subject: "the antenna",
    relation: "performs_at",
    object: "?v",
  });
  assert.ok(
    answers.some((a) => a.bindings["?v"] === "saturn lounge"),
    "alias resolves to canonical entity",
  );
}

// 6. Quote verification accepts verbatim + whitespace-mangled, rejects fabricated.
{
  const doc = "Meridian Audio Group is based in New Orleans, and insiders say so.";
  assert.ok(locateQuote(doc, "is based in New Orleans"), "verbatim quote located");
  assert.ok(locateQuote(doc, "is  based\nin New Orleans"), "whitespace-tolerant match");
  assert.equal(locateQuote(doc, "is based in Baton Rouge"), null, "fabricated quote rejected");
}

store.close();
console.log("All smoke tests passed.");
