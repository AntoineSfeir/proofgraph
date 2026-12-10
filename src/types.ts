/** Core domain types for ProofGraph. */

/**
 * A validity interval. Dates are ISO strings (YYYY-MM-DD); null means
 * unbounded on that side. Compared lexicographically.
 */
export interface Interval {
  from: string | null;
  to: string | null;
}

/** A fact as stored: a triple plus full provenance. */
export interface Fact {
  id: number;
  subject: string;
  relation: string;
  object: string;
  /** Source document path this fact was extracted from. Null for seeded/asserted facts. */
  sourceDoc: string | null;
  /** Verbatim quote from the source that supports this fact. */
  evidenceQuote: string | null;
  /** Character offsets of the quote in the source document. */
  spanStart: number | null;
  spanEnd: number | null;
  /** Extraction confidence in [0, 1]. Asserted facts get 1.0. */
  confidence: number;
  /** Which extractor produced it, e.g. "claude-opus-5-5" or "seed". */
  extractor: string;
  /** When this fact holds in the world. Null = unbounded (always, as far as we know). */
  validFrom: string | null;
  validTo: string | null;
  createdAt: string;
}

/** An atom in a rule: relation(subjectTerm, objectTerm). Terms starting with "?" are variables. */
export interface Atom {
  subject: string;
  relation: string;
  object: string;
}

/** A Horn rule: head :- body[0], body[1], ... */
export interface Rule {
  id: number;
  name: string;
  head: Atom;
  body: Atom[];
  /** Rule confidence in [0, 1]; multiplied into proofs that use it. */
  confidence: number;
  /** Where this rule came from: "hand" now; "mined", "llm" once the evolution loop lands. */
  origin: string;
  /** Archive status: "active" rules are used by the chainer; others are kept for lineage. */
  status: "active" | "archived" | "rejected";
  createdAt: string;
}

/** Variable bindings produced by unification. */
export type Bindings = Record<string, string>;

/** A node in a proof tree: how one goal was established. */
export interface ProofNode {
  /** The goal as proven, with variables substituted. */
  goal: Atom;
  /** Combined confidence of this subtree. */
  confidence: number;
  /** When this subtree's conclusion holds: intersection of its facts' intervals. */
  interval: Interval;
  /** True when this leaf is an abduced assumption, not an established fact. */
  assumed?: boolean;
  /** Either a stored fact... */
  fact?: Fact;
  /** ...or a rule application whose body atoms were themselves proven. */
  rule?: Rule;
  children?: ProofNode[];
}

/** One complete answer to a query: final bindings plus the proof that justifies them. */
export interface Answer {
  bindings: Bindings;
  /** The best single proof found (highest confidence). */
  proof: ProofNode;
  /**
   * Noisy-OR combination over distinct proofs: independent corroboration
   * raises confidence above any single chain's.
   */
  confidence: number;
  proofCount: number;
  /** When the answer holds: the intersection of its proof's fact intervals. */
  interval: Interval;
}

/** A set of missing premises that would complete a proof (abduction). */
export interface MissingPremises {
  /** Ground (or near-ground) atoms that, if established, complete a proof. */
  assume: Atom[];
}

/** A functional constraint: `relation(x, y) ∧ relation(x, z) ∧ y ≠ z` is a contradiction. */
export interface Constraint {
  id: number;
  type: "functional";
  relation: string;
  createdAt: string;
}

/** One detected inconsistency: two proofs of incompatible facts. */
export interface Contradiction {
  relation: string;
  subject: string;
  objects: string[];
  proofs: ProofNode[];
}

/** A held-out benchmark question for the evolution loop. */
export interface EvalQuestion {
  id: number;
  goal: Atom;
  /** The exhaustive set of acceptable bindings for the goal's variables. */
  expected: Bindings[];
  sourceDoc: string | null;
}

/** One event in a rule's history: proposed, validated, activated, rejected, archived. */
export interface LineageEvent {
  ruleId: number;
  ruleName: string;
  parentId: number | null;
  event: string;
  detail: unknown;
  createdAt: string;
}

/** The result of extracting one document. */
export interface ExtractionResult {
  accepted: number;
  rejected: { triple: string; reason: string }[];
}

/** Per-corpus domain config: the fixed relation schema the extractor is constrained to. */
export interface DomainConfig {
  name: string;
  description: string;
  relations: { name: string; description: string }[];
}
