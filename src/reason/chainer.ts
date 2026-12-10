/**
 * The frozen reasoning kernel: a depth-limited backward chainer with proof trees.
 *
 * This file is the trust anchor of the system. It is deliberately boring:
 * no LLM calls, no heuristics, no mutation. Given the same facts and rules,
 * it always produces the same answers and the same proofs.
 */

import type { Answer, Atom, Bindings, Fact, ProofNode, Rule } from "../types.js";
import type { Store } from "../db.js";

const MAX_DEPTH = 8;
const MAX_ANSWERS = 50;
/**
 * Hard ceiling on proof-search node expansions per query. Recursive rules
 * (which the evolution loop freely proposes) can otherwise blow up the search
 * exponentially; exhausting the budget simply means "no proof found within
 * bounds", which keeps the kernel deterministic and always-terminating.
 */
const MAX_EXPANSIONS = 20_000;

export function isVar(term: string): boolean {
  return term.startsWith("?");
}

/** Apply bindings to a term. */
function subst(term: string, b: Bindings): string {
  if (isVar(term)) {
    const bound = b[term];
    if (bound !== undefined) return subst(bound, b);
  }
  return term;
}

/** Apply bindings to an atom. */
export function substAtom(atom: Atom, b: Bindings): Atom {
  return {
    subject: subst(atom.subject, b),
    relation: subst(atom.relation, b),
    object: subst(atom.object, b),
  };
}

/** Unify two terms under existing bindings; returns extended bindings or null. */
function unifyTerm(a: string, bTerm: string, b: Bindings): Bindings | null {
  const x = subst(a, b);
  const y = subst(bTerm, b);
  if (x === y) return b;
  if (isVar(x)) return { ...b, [x]: y };
  if (isVar(y)) return { ...b, [y]: x };
  return null;
}

/** Unify a goal atom with a ground atom (fact) or rule head. */
function unifyAtom(goal: Atom, other: Atom, b: Bindings): Bindings | null {
  let out: Bindings | null = b;
  out = unifyTerm(goal.subject, other.subject, out);
  if (out === null) return null;
  out = unifyTerm(goal.relation, other.relation, out);
  if (out === null) return null;
  return unifyTerm(goal.object, other.object, out);
}

/** Rename a rule's variables so they can't collide with the query's. */
function freshen(rule: Rule, n: number): { head: Atom; body: Atom[] } {
  const rename = (t: string) => (isVar(t) ? `${t}__r${rule.id}_${n}` : t);
  const renameAtom = (a: Atom): Atom => ({
    subject: rename(a.subject),
    relation: rename(a.relation),
    object: rename(a.object),
  });
  return { head: renameAtom(rule.head), body: rule.body.map(renameAtom) };
}

interface ProofState {
  bindings: Bindings;
  proof: ProofNode;
}

export class Chainer {
  private rules: Rule[];
  private counter = 0;
  private expansions = 0;

  /** Rules default to the store's active set; pass a set explicitly to score candidates. */
  constructor(
    private store: Store,
    rules?: Rule[],
  ) {
    this.rules = rules ?? store.activeRules();
  }

  /**
   * Prove a goal. Returns every distinct answer (bindings + proof) found
   * within the depth limit, best confidence first.
   */
  query(goal: Atom): Answer[] {
    this.expansions = 0;
    const states = this.prove(goal, {}, 0, new Set());
    const seen = new Set<string>();
    const answers: Answer[] = [];
    for (const s of states) {
      const resolved = substAtom(goal, s.bindings);
      const key = `${resolved.subject}|${resolved.relation}|${resolved.object}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const bindings: Bindings = {};
      for (const term of [goal.subject, goal.relation, goal.object]) {
        if (isVar(term)) bindings[term] = subst(term, s.bindings);
      }
      answers.push({ bindings, proof: s.proof });
    }
    answers.sort((a, b) => b.proof.confidence - a.proof.confidence);
    return answers;
  }

  /** Resolve constant entity terms through the alias table. */
  private canonicalize(atom: Atom): Atom {
    return {
      subject: isVar(atom.subject) ? atom.subject : this.store.resolveEntity(atom.subject),
      relation: atom.relation,
      object: isVar(atom.object) ? atom.object : this.store.resolveEntity(atom.object),
    };
  }

  private prove(
    goal: Atom,
    bindings: Bindings,
    depth: number,
    visited: Set<string>,
  ): ProofState[] {
    if (depth > MAX_DEPTH) return [];
    if (++this.expansions > MAX_EXPANSIONS) return [];
    const current = this.canonicalize(substAtom(goal, bindings));
    const goalKey = `${current.subject}|${current.relation}|${current.object}`;
    if (visited.has(goalKey)) return []; // cycle guard
    const nextVisited = new Set(visited);
    nextVisited.add(goalKey);

    const results: ProofState[] = [];

    // 1. Ground facts.
    for (const fact of this.store.matchFacts(current)) {
      const factAtom: Atom = {
        subject: fact.subject,
        relation: fact.relation,
        object: fact.object,
      };
      const b = unifyAtom(current, factAtom, bindings);
      if (b === null) continue;
      results.push({
        bindings: b,
        proof: { goal: factAtom, confidence: fact.confidence, fact },
      });
      if (results.length >= MAX_ANSWERS) return results;
    }

    // 2. Rules whose head unifies with the goal.
    for (const rule of this.rules) {
      const { head, body } = freshen(rule, this.counter++);
      const b0 = unifyAtom(current, head, bindings);
      if (b0 === null) continue;

      let partials: { bindings: Bindings; children: ProofNode[] }[] = [
        { bindings: b0, children: [] },
      ];
      for (const bodyAtom of body) {
        const next: typeof partials = [];
        for (const p of partials) {
          for (const sub of this.prove(bodyAtom, p.bindings, depth + 1, nextVisited)) {
            next.push({
              bindings: sub.bindings,
              children: [...p.children, sub.proof],
            });
            if (next.length >= MAX_ANSWERS) break;
          }
        }
        partials = next;
        if (partials.length === 0) break;
      }

      for (const p of partials) {
        const confidence =
          rule.confidence *
          p.children.reduce((acc, c) => acc * c.confidence, 1);
        results.push({
          bindings: p.bindings,
          proof: {
            goal: substAtom(current, p.bindings),
            confidence,
            rule,
            children: p.children,
          },
        });
        if (results.length >= MAX_ANSWERS) return results;
      }
    }

    return results;
  }
}

/** Render a proof tree as indented text, bottoming out in source citations. */
export function renderProof(node: ProofNode, indent = 0): string {
  const pad = "  ".repeat(indent);
  const goalStr = `${node.goal.subject} ${node.goal.relation} ${node.goal.object}`;
  const conf = node.confidence.toFixed(2);
  if (node.fact) {
    const f: Fact = node.fact;
    const src = f.sourceDoc
      ? `${f.sourceDoc} — "${truncate(f.evidenceQuote ?? "", 80)}"`
      : `asserted (${f.extractor})`;
    return `${pad}✓ ${goalStr}  [${conf}]  ← ${src}`;
  }
  const lines = [`${pad}✓ ${goalStr}  [${conf}]  ← rule ${node.rule?.name}`];
  for (const child of node.children ?? []) {
    lines.push(renderProof(child, indent + 1));
  }
  return lines.join("\n");
}

function truncate(s: string, n: number): string {
  return s.length <= n ? s : s.slice(0, n - 1) + "…";
}
