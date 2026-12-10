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

// ── Evolution loop ───────────────────────────────────────────────────────────
// A store with facts, eval questions, and ZERO rules must discover a rule set
// that answers every eval question — and must reject productive-but-wrong rules.
{
  const { evolve } = await import("./evolve/evolve.js");
  const { benchmark } = await import("./evolve/benchmark.js");

  const s2 = new Store(":memory:");
  const facts2: Array<[string, string, string]> = [
    ["velvet antenna", "signed_to", "copper wire records"],
    ["hollow palms", "signed_to", "copper wire records"],
    ["meridian audio group", "acquired", "copper wire records"],
    ["meridian audio group", "based_in", "new orleans"],
    ["velvet antenna", "performs_at", "saturn lounge"],
    ["saturn lounge", "located_in", "lafayette"],
    ["ramona quave", "member_of", "velvet antenna"],
    ["ramona quave", "manages", "hollow palms"],
  ];
  for (const [subj, rel, obj] of facts2) {
    s2.insertFact({
      subject: subj,
      relation: rel,
      object: obj,
      sourceDoc: null,
      evidenceQuote: null,
      spanStart: null,
      spanEnd: null,
      confidence: 1.0,
      extractor: "seed",
    });
  }
  const evals = JSON.parse(
    readFileSync(new URL("../corpus/sample/evals.json", import.meta.url), "utf8"),
  ) as Array<{ goal: string; expected: Record<string, string>[] }>;
  const { parseGoal } = await import("./goal.js");
  for (const q of evals) {
    const expected = q.expected.map((b) =>
      Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.replaceAll("_", " ")])),
    );
    s2.insertEvalQuestion(parseGoal(q.goal), expected);
  }

  const zeroRules = benchmark(s2, s2.evalQuestions(), s2.activeRules());
  assert.ok(zeroRules.correct < zeroRules.expectedTotal, "baseline is beatable");

  const report = evolve(s2, { maxGenerations: 10 });
  assert.ok(report.after.correct > report.before.correct, "evolution improved coverage");
  assert.equal(
    report.after.correct,
    report.after.expectedTotal,
    `full coverage after evolution, got ${report.after.correct}/${report.after.expectedTotal}`,
  );
  assert.equal(report.after.spurious, 0, "no spurious answers accepted");

  // Lineage: every active mined rule carries proposed → validated → activated.
  const activeMined = s2.allRules().filter((r) => r.status === "active" && r.origin === "mined");
  assert.ok(activeMined.length >= 3, `expected ≥3 discovered rules, got ${activeMined.length}`);
  const events = s2.lineage();
  for (const r of activeMined) {
    const mine = events.filter((e) => e.ruleId === r.id).map((e) => e.event);
    assert.deepEqual(mine, ["proposed", "validated", "activated"], `lineage for ${r.name}`);
  }

  // Determinism: a second run from the same state is a no-op (fixpoint reached).
  const again = evolve(s2, { maxGenerations: 10 });
  assert.equal(again.after.correct, report.after.correct, "evolution is at a fixpoint");

  s2.close();
}

console.log("All smoke tests passed.");
