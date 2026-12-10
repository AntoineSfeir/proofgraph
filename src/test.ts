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
    validFrom: null,
    validTo: null,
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
    Math.abs(hit.confidence - 0.63) < 1e-9,
    `confidence propagation, got ${hit.confidence}`,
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

// ── Temporal reasoning ───────────────────────────────────────────────────────
{
  const seedFact = (
    s: string,
    r: string,
    o: string,
    validFrom: string | null = null,
    validTo: string | null = null,
    confidence = 1.0,
  ) =>
    store.insertFact({
      subject: s,
      relation: r,
      object: o,
      sourceDoc: null,
      evidenceQuote: null,
      spanStart: null,
      spanEnd: null,
      confidence,
      extractor: "seed",
      validFrom,
      validTo,
    });

  // Time-scope the acquisition: before March it hadn't happened.
  store.db
    .prepare("UPDATE facts SET valid_from = '2026-03-01' WHERE relation = 'acquired'")
    .run();

  const chainer = new Chainer(store);
  const before = chainer.query(
    { subject: "velvet antenna", relation: "signed_to", object: "meridian audio group" },
    { at: "2026-01-15" },
  );
  assert.equal(before.length, 0, "as-of query before the acquisition finds no proof");

  const after = new Chainer(store).query(
    { subject: "velvet antenna", relation: "signed_to", object: "meridian audio group" },
    { at: "2026-06-15" },
  );
  assert.equal(after.length, 1, "as-of query after the acquisition proves");
  assert.equal(after[0]!.interval.from, "2026-03-01", "answer carries its validity interval");

  // Non-overlapping premises can't combine: a fact valid only before March
  // can't join the acquisition in one proof.
  seedFact("stray cassette club", "signed_to", "copper wire records", null, "2026-01-31");
  const stray = new Chainer(store).query({
    subject: "stray cassette club",
    relation: "signed_to",
    object: "meridian audio group",
  });
  assert.equal(stray.length, 0, "premises with disjoint intervals never combine");
}

// ── Noisy-OR corroboration ───────────────────────────────────────────────────
{
  const seedFact = (s: string, r: string, o: string, doc: string, confidence: number) =>
    store.insertFact({
      subject: s,
      relation: r,
      object: o,
      sourceDoc: doc,
      evidenceQuote: null,
      spanStart: null,
      spanEnd: null,
      confidence,
      extractor: "seed",
      validFrom: null,
      validTo: null,
    });
  // The same fact from two independent documents.
  seedFact("hollow palms", "based_in", "lafayette", "docA", 0.8);
  seedFact("hollow palms", "based_in", "lafayette", "docB", 0.8);
  const answers = new Chainer(store).query({
    subject: "hollow palms",
    relation: "based_in",
    object: "?city",
  });
  const lafayette = answers.find((a) => a.bindings["?city"] === "lafayette");
  assert.ok(lafayette, "corroborated fact provable");
  assert.ok(lafayette.proofCount >= 2, "two distinct proofs counted");
  // noisy-OR: 1 - (1-0.8)(1-0.8) = 0.96 (possibly higher with more proofs)
  assert.ok(
    lafayette.confidence >= 0.96 - 1e-9,
    `corroboration raises confidence, got ${lafayette.confidence}`,
  );
  assert.ok(lafayette.confidence < 1, "confidence stays below certainty");
}

// ── Abduction ────────────────────────────────────────────────────────────────
{
  // "ramona based_in ?" is unprovable (she has no label), but the chain rule
  // is one premise short — abduction should name it.
  const chainer = new Chainer(store);
  const none = chainer.query({ subject: "ramona quave", relation: "based_in", object: "?city" });
  assert.equal(none.length, 0, "goal is unprovable");
  const missing = chainer.abduce({
    subject: "ramona quave",
    relation: "based_in",
    object: "?city",
  });
  assert.ok(missing.length > 0, "abduction finds missing premises");
  assert.ok(
    missing.some((m) =>
      m.assume.some((a) => a.relation === "signed_to" && a.subject === "ramona quave"),
    ),
    `missing premise names the signed_to gap, got ${JSON.stringify(missing)}`,
  );
}

// ── Contradiction sweep ──────────────────────────────────────────────────────
{
  const { sweep } = await import("./reason/consistency.js");
  store.addConstraint("located_in");
  assert.equal(sweep(store).length, 0, "consistent graph has no contradictions");

  // Inject a conflicting extraction: the venue in a second city, same time.
  store.insertFact({
    subject: "saturn lounge",
    relation: "located_in",
    object: "baton rouge",
    sourceDoc: "docC",
    evidenceQuote: null,
    spanStart: null,
    spanEnd: null,
    confidence: 0.7,
    extractor: "seed",
    validFrom: null,
    validTo: null,
  });
  const found = sweep(store);
  assert.equal(found.length, 1, "conflicting functional relation detected");
  assert.equal(found[0]!.subject, "saturn lounge");
  assert.ok(found[0]!.objects.includes("lafayette") && found[0]!.objects.includes("baton rouge"));

  // Time-scoping BOTH sides dissolves the contradiction (the venue moved):
  // an unbounded fact overlaps every era, so one-sided scoping rightly isn't enough.
  store.db
    .prepare("UPDATE facts SET valid_to = '2020-12-31' WHERE object = 'baton rouge'")
    .run();
  assert.equal(sweep(store).length, 1, "unbounded fact still overlaps the scoped one");
  store.db
    .prepare(
      "UPDATE facts SET valid_from = '2021-01-01' WHERE object = 'lafayette' AND relation = 'located_in'",
    )
    .run();
  assert.equal(sweep(store).length, 0, "disjoint eras are not a contradiction");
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
      validFrom: null,
      validTo: null,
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
