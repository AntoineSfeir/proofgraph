/**
 * The frozen reasoning kernel: a depth-limited backward chainer with proof
 * trees, temporal validity, noisy-OR corroboration, and abduction.
 *
 * This file is the trust anchor of the system. It is deliberately boring:
 * no LLM calls, no heuristics, no mutation. Given the same facts and rules,
 * it always produces the same answers and the same proofs.
 *
 * Temporal semantics: every fact carries a validity interval (null-bounded =
 * unbounded). A rule application is valid only where its premises' intervals
 * overlap; a proof's interval is the intersection of its leaves'. An `at`
 * date restricts proofs to facts valid on that date.
 */

import type {
  Answer,
  Atom,
  Bindings,
  Fact,
  Interval,
  MissingPremises,
  ProofNode,
  Rule,
} from "../types.js";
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
const MAX_ASSUMPTIONS = 2;

export function isVar(term: string): boolean {
  return term.startsWith("?");
}

// ── Intervals ────────────────────────────────────────────────────────────────

export const ALWAYS: Interval = { from: null, to: null };

/** Intersect two validity intervals; null if they don't overlap. */
export function intersect(a: Interval, b: Interval): Interval | null {
  const from = a.from === null ? b.from : b.from === null ? a.from : a.from > b.from ? a.from : b.from;
  const to = a.to === null ? b.to : b.to === null ? a.to : a.to < b.to ? a.to : b.to;
  if (from !== null && to !== null && from > to) return null;
  return { from, to };
}

export function contains(i: Interval, date: string): boolean {
  if (i.from !== null && date < i.from) return false;
  if (i.to !== null && date > i.to) return false;
  return true;
}

// ── Unification ──────────────────────────────────────────────────────────────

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

// ── Proof search ─────────────────────────────────────────────────────────────

interface ProofState {
  bindings: Bindings;
  proof: ProofNode;
  /** Atoms assumed rather than established (abduction); unsubstituted. */
  assumptions: Atom[];
}

export interface QueryOptions {
  /** Restrict proofs to facts valid on this ISO date. */
  at?: string | null;
}

function proofHash(node: ProofNode): string {
  const own = node.fact ? `f${node.fact.id}` : node.assumed ? `a` : `r${node.rule?.id}`;
  const kids = (node.children ?? []).map(proofHash).join(",");
  return kids ? `${own}(${kids})` : own;
}

function countVars(atom: Atom): number {
  return [atom.subject, atom.relation, atom.object].filter(isVar).length;
}

/** Rename leftover internal variables (?y__r3_17) to presentable ones (?something). */
function friendlyVars(atom: Atom): Atom {
  const pretty = (t: string) => (isVar(t) ? "?something" : t);
  return { subject: pretty(atom.subject), relation: atom.relation, object: pretty(atom.object) };
}

export class Chainer {
  private rules: Rule[];
  private counter = 0;
  private expansions = 0;
  private at: string | null = null;
  private assumptionBudget = 0;

  /** Rules default to the store's active set; pass a set explicitly to score candidates. */
  constructor(
    private store: Store,
    rules?: Rule[],
  ) {
    this.rules = rules ?? store.activeRules();
  }

  /**
   * Prove a goal. Returns every distinct answer found within bounds, with
   * noisy-OR confidence over its distinct proofs, best proof first.
   */
  query(goal: Atom, opts: QueryOptions = {}): Answer[] {
    this.expansions = 0;
    this.at = opts.at ?? null;
    this.assumptionBudget = 0;
    const states = this.prove(goal, {}, 0, new Set());

    // Group states by resolved answer; combine confidences over distinct proofs.
    const groups = new Map<string, { bindings: Bindings; proofs: ProofNode[] }>();
    for (const s of states) {
      const resolved = substAtom(goal, s.bindings);
      const key = `${resolved.subject}|${resolved.relation}|${resolved.object}`;
      let g = groups.get(key);
      if (!g) {
        const bindings: Bindings = {};
        for (const term of [goal.subject, goal.relation, goal.object]) {
          if (isVar(term)) bindings[term] = subst(term, s.bindings);
        }
        g = { bindings, proofs: [] };
        groups.set(key, g);
      }
      g.proofs.push(s.proof);
    }

    const answers: Answer[] = [];
    for (const g of groups.values()) {
      const seen = new Set<string>();
      const distinct: ProofNode[] = [];
      for (const p of g.proofs) {
        const h = proofHash(p);
        if (seen.has(h)) continue;
        seen.add(h);
        distinct.push(p);
      }
      distinct.sort((a, b) => b.confidence - a.confidence);
      const best = distinct[0];
      if (!best) continue;
      const combined = 1 - distinct.reduce((acc, p) => acc * (1 - p.confidence), 1);
      answers.push({
        bindings: g.bindings,
        proof: best,
        confidence: combined,
        proofCount: distinct.length,
        interval: best.interval,
      });
    }
    answers.sort((a, b) => b.confidence - a.confidence);
    return answers;
  }

  /**
   * Abduction: when a goal cannot be proven, find the smallest sets of
   * missing premises that would complete a proof. Returns up to five sets,
   * smallest first. The premises are resolved as far as bindings allow.
   */
  abduce(goal: Atom, opts: QueryOptions = {}): MissingPremises[] {
    this.expansions = 0;
    this.at = opts.at ?? null;
    this.assumptionBudget = MAX_ASSUMPTIONS;
    const states = this.prove(goal, {}, 0, new Set());
    this.assumptionBudget = 0;

    const seen = new Set<string>();
    const out: MissingPremises[] = [];
    for (const s of states) {
      if (s.assumptions.length === 0) continue; // real proof, not a hypothesis
      const assume = s.assumptions.map((a) =>
        friendlyVars(substAtom(a, s.bindings)),
      );
      const key = assume
        .map((a) => `${a.subject}|${a.relation}|${a.object}`)
        .sort()
        .join(";;");
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ assume });
    }
    out.sort((a, b) => a.assume.length - b.assume.length);
    // Occam: only the smallest hypotheses are worth showing.
    const minSize = out[0]?.assume.length ?? 0;
    return out.filter((m) => m.assume.length === minSize).slice(0, 5);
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
      const interval: Interval = { from: fact.validFrom, to: fact.validTo };
      if (this.at !== null && !contains(interval, this.at)) continue;
      const factAtom: Atom = {
        subject: fact.subject,
        relation: fact.relation,
        object: fact.object,
      };
      const b = unifyAtom(current, factAtom, bindings);
      if (b === null) continue;
      results.push({
        bindings: b,
        proof: { goal: factAtom, confidence: fact.confidence, interval, fact },
        assumptions: [],
      });
      if (results.length >= MAX_ANSWERS) return results;
    }

    // 2. Rules whose head unifies with the goal.
    for (const rule of this.rules) {
      const { head, body } = freshen(rule, this.counter++);
      const b0 = unifyAtom(current, head, bindings);
      if (b0 === null) continue;

      let partials: {
        bindings: Bindings;
        children: ProofNode[];
        assumptions: Atom[];
        interval: Interval;
      }[] = [{ bindings: b0, children: [], assumptions: [], interval: ALWAYS }];

      for (const bodyAtom of body) {
        const next: typeof partials = [];
        for (const p of partials) {
          const sub = this.prove(bodyAtom, p.bindings, depth + 1, nextVisited);
          // Abduction branch FIRST: assume this premise if nothing REALLY
          // established it (deeper assumption-laden paths don't count).
          // Putting the direct assumption ahead of recursive assumption
          // chains keeps minimal hypotheses from being crowded out by the
          // answer cap.
          const reallyProven = sub.some((s) => s.assumptions.length === 0);
          if (
            this.assumptionBudget > 0 &&
            p.assumptions.length < this.assumptionBudget &&
            !reallyProven
          ) {
            const resolved = substAtom(bodyAtom, p.bindings);
            if (countVars(resolved) <= 1) {
              next.push({
                bindings: p.bindings,
                children: [
                  ...p.children,
                  { goal: resolved, confidence: 1, interval: ALWAYS, assumed: true },
                ],
                assumptions: [...p.assumptions, bodyAtom],
                interval: p.interval,
              });
            }
          }
          for (const s of sub) {
            const merged = intersect(p.interval, s.proof.interval);
            if (merged === null) continue; // premises never hold at the same time
            if (p.assumptions.length + s.assumptions.length > MAX_ASSUMPTIONS) continue;
            next.push({
              bindings: s.bindings,
              children: [...p.children, s.proof],
              assumptions: [...p.assumptions, ...s.assumptions],
              interval: merged,
            });
            if (next.length >= MAX_ANSWERS) break;
          }
        }
        // Fewer assumptions first, so minimal hypotheses survive truncation.
        if (this.assumptionBudget > 0) {
          next.sort((a, b) => a.assumptions.length - b.assumptions.length);
        }
        partials = next;
        if (partials.length === 0) break;
      }

      for (const p of partials) {
        const confidence =
          rule.confidence * p.children.reduce((acc, c) => acc * c.confidence, 1);
        results.push({
          bindings: p.bindings,
          proof: {
            goal: substAtom(current, p.bindings),
            confidence,
            interval: p.interval,
            rule,
            children: p.children,
          },
          assumptions: p.assumptions,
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
  const when =
    node.interval.from || node.interval.to
      ? `  {${node.interval.from ?? "…"} → ${node.interval.to ?? "…"}}`
      : "";
  if (node.assumed) {
    return `${pad}? ${goalStr}  [assumed — not established]`;
  }
  if (node.fact) {
    const f: Fact = node.fact;
    const src = f.sourceDoc
      ? `${f.sourceDoc} — "${truncate(f.evidenceQuote ?? "", 80)}"`
      : `asserted (${f.extractor})`;
    return `${pad}✓ ${goalStr}  [${conf}]${when}  ← ${src}`;
  }
  const lines = [`${pad}✓ ${goalStr}  [${conf}]${when}  ← rule ${node.rule?.name}`];
  for (const child of node.children ?? []) {
    lines.push(renderProof(child, indent + 1));
  }
  return lines.join("\n");
}

function truncate(s: string, n: number): string {
  return s.length <= n ? s : s.slice(0, n - 1) + "…";
}
