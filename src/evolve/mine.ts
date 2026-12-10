/**
 * Offline candidate generation: enumerate small Horn-rule shapes over the
 * relation vocabulary. No LLM, fully deterministic. The empirical gate
 * (benchmark.ts) decides which candidates survive — this file only proposes.
 *
 * Shapes, for a head  rH(?x, ?z):
 *   chain:          rH(?x,?z) :- r1(?x,?y), r2(?y,?z)
 *   shared-object:  rH(?x,?z) :- r1(?x,?y), r2(?z,?y)
 *   implication:    rH(?x,?z) :- r1(?x,?z)           (r1 ≠ rH)
 */

import type { Atom, Rule } from "../types.js";

export type CandidateRule = Pick<Rule, "name" | "head" | "body" | "confidence"> & {
  shape: "chain" | "shared-object" | "implication";
};

const MINED_CONFIDENCE = 0.8;

/** Positional variable normalization so structurally equal rules compare equal. */
export function signature(head: Atom, body: Atom[]): string {
  const map = new Map<string, string>();
  const norm = (t: string) => {
    if (!t.startsWith("?")) return t;
    if (!map.has(t)) map.set(t, `?v${map.size}`);
    return map.get(t)!;
  };
  const atom = (a: Atom) => `${norm(a.subject)}|${a.relation}|${norm(a.object)}`;
  return [atom(head), ...body.map(atom)].join(";;");
}

/**
 * A ground atom set — usually the deductive closure under the current rules —
 * used to prune candidates whose body patterns have no instances in the data.
 * This is the AMIE-style support check: a rule with zero body support can
 * never fire, so scoring it is wasted work.
 */
export interface GroundAtoms {
  /** relation → list of [subject, object] pairs */
  byRelation: Map<string, [string, string][]>;
}

function hasChainSupport(g: GroundAtoms, r1: string, r2: string): boolean {
  const a = g.byRelation.get(r1);
  const b = g.byRelation.get(r2);
  if (!a || !b) return false;
  const mids = new Set(b.map(([s]) => s));
  return a.some(([, o]) => mids.has(o));
}

function hasSharedObjectSupport(g: GroundAtoms, r1: string, r2: string): boolean {
  const a = g.byRelation.get(r1);
  const b = g.byRelation.get(r2);
  if (!a || !b) return false;
  const objs = new Set(b.map(([, o]) => o));
  return a.some(([, o]) => objs.has(o));
}

/**
 * Enumerate candidates.
 * @param relations  every relation usable in a body (stored facts + heads of active rules)
 * @param targets    relations worth deriving (the eval questions' relations)
 * @param known      signatures of rules that already exist (any status)
 * @param ground     deductive closure for support pruning (optional: no pruning without it)
 */
export function mineCandidates(
  relations: string[],
  targets: string[],
  known: Set<string>,
  ground?: GroundAtoms,
): CandidateRule[] {
  const rels = [...new Set(relations)].sort();
  const heads = [...new Set(targets)].sort();
  const out: CandidateRule[] = [];

  const push = (c: CandidateRule) => {
    const sig = signature(c.head, c.body);
    if (known.has(sig)) return;
    known.add(sig);
    out.push(c);
  };

  for (const rH of heads) {
    const head: Atom = { subject: "?x", relation: rH, object: "?z" };

    for (const r1 of rels) {
      // implication
      if (r1 !== rH && (!ground || (ground.byRelation.get(r1)?.length ?? 0) > 0)) {
        push({
          name: `${rH}<-${r1}`,
          head,
          body: [{ subject: "?x", relation: r1, object: "?z" }],
          confidence: MINED_CONFIDENCE,
          shape: "implication",
        });
      }
      for (const r2 of rels) {
        if (!ground || hasChainSupport(ground, r1, r2)) {
          push({
            name: `${rH}<-${r1}+${r2}`,
            head,
            body: [
              { subject: "?x", relation: r1, object: "?y" },
              { subject: "?y", relation: r2, object: "?z" },
            ],
            confidence: MINED_CONFIDENCE,
            shape: "chain",
          });
        }
        if (!ground || hasSharedObjectSupport(ground, r1, r2)) {
          push({
            name: `${rH}<-${r1}~${r2}`,
            head,
            body: [
              { subject: "?x", relation: r1, object: "?y" },
              { subject: "?z", relation: r2, object: "?y" },
            ],
            confidence: MINED_CONFIDENCE,
            shape: "shared-object",
          });
        }
      }
    }
  }

  return out;
}
