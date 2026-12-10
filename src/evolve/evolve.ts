/**
 * The evolution driver (the Darwin Gödel Machine pattern, applied to knowledge
 * instead of code):
 *
 *   1. Candidates are PROPOSED (statistical miner here, LLM proposer in
 *      propose.ts) — proposers have no authority over truth.
 *   2. Each candidate is SCORED empirically on the held-out eval set.
 *   3. A candidate is ACCEPTED only if it strictly increases correct answers
 *      without adding spurious ones; the single best candidate is activated
 *      per generation, then everything is rescored against the new baseline.
 *   4. Every decision is RECORDED in rule lineage: scores, generation, shape.
 *
 * The reasoning kernel is never touched. Only the rulebook evolves.
 */

import { Chainer } from "../reason/chainer.js";
import type { Store } from "../db.js";
import type { EvalQuestion, Rule } from "../types.js";
import { benchmark, improves, type BenchmarkResult } from "./benchmark.js";
import { mineCandidates, signature, type CandidateRule, type GroundAtoms } from "./mine.js";

export interface GenerationReport {
  generation: number;
  candidatesScored: number;
  accepted: CandidateRule | null;
  baseline: BenchmarkResult;
  afterAccept: BenchmarkResult | null;
  /** Candidates that gained correct answers but also added spurious ones — archived as near misses. */
  nearMisses: { candidate: CandidateRule; result: BenchmarkResult }[];
}

export interface EvolveReport {
  generations: GenerationReport[];
  before: BenchmarkResult;
  after: BenchmarkResult;
}

function relationVocabulary(store: Store, active: Rule[]): string[] {
  const rels = new Set<string>();
  for (const f of store.allFacts()) rels.add(f.relation);
  for (const r of active) rels.add(r.head.relation);
  return [...rels];
}

/**
 * Materialize the deductive closure (ground atoms derivable under the current
 * rules) for support-based candidate pruning. Mining over the closure — not
 * just the base facts — is what lets later generations build on relations
 * that only earlier discoveries made derivable.
 */
function deductiveClosure(store: Store, active: Rule[], relations: string[]): GroundAtoms {
  const byRelation = new Map<string, [string, string][]>();
  for (const rel of relations) {
    const chainer = new Chainer(store, active);
    const answers = chainer.query({ subject: "?s", relation: rel, object: "?o" });
    const pairs: [string, string][] = [];
    for (const a of answers) {
      const s = a.bindings["?s"];
      const o = a.bindings["?o"];
      if (s !== undefined && o !== undefined) pairs.push([s, o]);
    }
    byRelation.set(rel, pairs);
  }
  return { byRelation };
}

export function evolve(
  store: Store,
  opts: { maxGenerations?: number; proposer?: (known: Set<string>) => CandidateRule[] } = {},
): EvolveReport {
  const maxGenerations = opts.maxGenerations ?? 10;
  const questions: EvalQuestion[] = store.evalQuestions();
  if (questions.length === 0) {
    throw new Error("No eval questions loaded. Run load-evals first — evolution needs a fitness function.");
  }

  const generations: GenerationReport[] = [];
  const before = benchmark(store, questions, store.activeRules());

  for (let gen = 1; gen <= maxGenerations; gen++) {
    const active = store.activeRules();
    const baseline = benchmark(store, questions, active);
    if (baseline.correct === baseline.expectedTotal && baseline.spurious === 0) break;

    // Known signatures: every rule ever recorded, any status.
    const known = new Set(store.allRules().map((r) => signature(r.head, r.body)));

    const targets = [...new Set(questions.map((q) => q.goal.relation))];
    const vocab = relationVocabulary(store, active);
    const candidates = opts.proposer
      ? opts.proposer(known)
      : mineCandidates(vocab, targets, known, deductiveClosure(store, active, vocab));

    let best: { candidate: CandidateRule; result: BenchmarkResult } | null = null;
    const nearMisses: { candidate: CandidateRule; result: BenchmarkResult }[] = [];

    for (const candidate of candidates) {
      const trial: Rule = {
        id: -1,
        name: candidate.name,
        head: candidate.head,
        body: candidate.body,
        confidence: candidate.confidence,
        origin: "mined",
        status: "active",
        createdAt: "",
      };
      const result = benchmark(store, questions, [...active, trial]);
      if (improves(result, baseline)) {
        if (
          best === null ||
          result.correct > best.result.correct ||
          (result.correct === best.result.correct && result.spurious < best.result.spurious)
        ) {
          best = { candidate, result };
        }
      } else if (result.correct > baseline.correct) {
        nearMisses.push({ candidate, result });
      }
    }

    // Archive interesting failures (gained coverage but paid in wrong answers).
    for (const miss of nearMisses.slice(0, 5)) {
      const id = store.insertRule({
        name: miss.candidate.name,
        head: miss.candidate.head,
        body: miss.candidate.body,
        confidence: miss.candidate.confidence,
        origin: "mined",
        status: "rejected",
      });
      store.recordLineage(id, "proposed", { generation: gen, shape: miss.candidate.shape });
      store.recordLineage(id, "rejected", {
        generation: gen,
        correct: miss.result.correct,
        spurious: miss.result.spurious,
        baselineCorrect: baseline.correct,
        baselineSpurious: baseline.spurious,
        reason: "added spurious answers",
      });
    }

    let afterAccept: BenchmarkResult | null = null;
    if (best) {
      const id = store.insertRule({
        name: best.candidate.name,
        head: best.candidate.head,
        body: best.candidate.body,
        confidence: best.candidate.confidence,
        origin: "mined",
        status: "active",
      });
      store.recordLineage(id, "proposed", { generation: gen, shape: best.candidate.shape });
      store.recordLineage(id, "validated", {
        generation: gen,
        correct: best.result.correct,
        spurious: best.result.spurious,
        baselineCorrect: baseline.correct,
        baselineSpurious: baseline.spurious,
        evalQuestions: questions.length,
      });
      store.recordLineage(id, "activated", { generation: gen });
      afterAccept = best.result;
    }

    generations.push({
      generation: gen,
      candidatesScored: candidates.length,
      accepted: best?.candidate ?? null,
      baseline,
      afterAccept,
      nearMisses,
    });

    if (!best) break; // fixpoint: nothing improves
  }

  const after = benchmark(store, questions, store.activeRules());
  return { generations, before, after };
}
