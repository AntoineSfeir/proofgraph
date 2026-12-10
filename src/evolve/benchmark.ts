/**
 * The fitness function: run every eval question through the chainer with a
 * given rule set and count what came back.
 *
 * `expected` on a question is treated as exhaustive: an answer that matches no
 * expected binding counts as spurious. That is what lets the empirical gate
 * reject rules that are "productive but wrong".
 */

import { Chainer } from "../reason/chainer.js";
import type { Store } from "../db.js";
import type { Bindings, EvalQuestion, Rule } from "../types.js";

export interface QuestionScore {
  questionId: number;
  /** How many of the expected bindings were proven. */
  found: number;
  expected: number;
  /** Answers that match no expected binding. */
  spurious: number;
}

export interface BenchmarkResult {
  correct: number;
  expectedTotal: number;
  spurious: number;
  perQuestion: QuestionScore[];
}

function sameBindings(a: Bindings, b: Bindings): boolean {
  const ak = Object.keys(a);
  const bk = Object.keys(b);
  if (ak.length !== bk.length) return false;
  return ak.every((k) => a[k] === b[k]);
}

export function benchmark(
  store: Store,
  questions: EvalQuestion[],
  rules: Rule[],
): BenchmarkResult {
  const result: BenchmarkResult = {
    correct: 0,
    expectedTotal: 0,
    spurious: 0,
    perQuestion: [],
  };

  for (const q of questions) {
    const chainer = new Chainer(store, rules);
    const answers = chainer.query(q.goal);
    let found = 0;
    let spurious = 0;
    const matched = new Set<number>();
    for (const answer of answers) {
      const idx = q.expected.findIndex(
        (exp, i) => !matched.has(i) && sameBindings(answer.bindings, exp),
      );
      if (idx >= 0) {
        matched.add(idx);
        found += 1;
      } else {
        spurious += 1;
      }
    }
    result.correct += found;
    result.expectedTotal += q.expected.length;
    result.spurious += spurious;
    result.perQuestion.push({
      questionId: q.id,
      found,
      expected: q.expected.length,
      spurious,
    });
  }

  return result;
}

/** Strictly better: more correct answers, no new spurious ones. */
export function improves(candidate: BenchmarkResult, base: BenchmarkResult): boolean {
  return candidate.correct > base.correct && candidate.spurious <= base.spurious;
}
