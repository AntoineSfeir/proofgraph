/** Core domain types for ProofGraph. */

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
  /** Either a stored fact... */
  fact?: Fact;
  /** ...or a rule application whose body atoms were themselves proven. */
  rule?: Rule;
  children?: ProofNode[];
}

/** One complete answer to a query: final bindings plus the proof that justifies them. */
export interface Answer {
  bindings: Bindings;
  proof: ProofNode;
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
