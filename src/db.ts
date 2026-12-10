import Database from "better-sqlite3";
import type {
  Atom,
  Bindings,
  Constraint,
  EvalQuestion,
  Fact,
  LineageEvent,
  Rule,
} from "./types.js";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS entities (
  name       TEXT PRIMARY KEY,
  canonical  TEXT NOT NULL,          -- the entity this name resolves to (itself if canonical)
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS facts (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  subject        TEXT NOT NULL,
  relation       TEXT NOT NULL,
  object         TEXT NOT NULL,
  source_doc     TEXT,
  evidence_quote TEXT,
  span_start     INTEGER,
  span_end       INTEGER,
  confidence     REAL NOT NULL,
  extractor      TEXT NOT NULL,
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(subject, relation, object, source_doc)
);
CREATE INDEX IF NOT EXISTS idx_facts_relation ON facts(relation);
CREATE INDEX IF NOT EXISTS idx_facts_subject  ON facts(subject);

CREATE TABLE IF NOT EXISTS rules (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL UNIQUE,
  head       TEXT NOT NULL,           -- JSON Atom
  body       TEXT NOT NULL,           -- JSON Atom[]
  confidence REAL NOT NULL,
  origin     TEXT NOT NULL,           -- hand | mined | llm
  status     TEXT NOT NULL DEFAULT 'active',  -- active | archived | rejected
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Lineage for the evolution loop (populated from P3 on).
CREATE TABLE IF NOT EXISTS rule_lineage (
  rule_id    INTEGER NOT NULL REFERENCES rules(id),
  parent_id  INTEGER REFERENCES rules(id),
  event      TEXT NOT NULL,           -- proposed | validated | activated | archived | rejected
  detail     TEXT,                    -- JSON: benchmark scores, proposer, graph snapshot
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS eval_questions (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  goal       TEXT NOT NULL,           -- JSON Atom with variables
  expected   TEXT NOT NULL,           -- JSON expected bindings
  source_doc TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS constraints (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  type       TEXT NOT NULL,           -- functional
  relation   TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

export class Store {
  readonly db: Database.Database;

  constructor(path: string) {
    this.db = new Database(path);
    this.db.pragma("journal_mode = WAL");
    this.db.exec(SCHEMA);
    this.migrate();
  }

  /** Additive migrations for databases created before a column existed. */
  private migrate(): void {
    const cols = (
      this.db.prepare("PRAGMA table_info(facts)").all() as { name: string }[]
    ).map((c) => c.name);
    if (!cols.includes("valid_from")) {
      this.db.exec("ALTER TABLE facts ADD COLUMN valid_from TEXT");
    }
    if (!cols.includes("valid_to")) {
      this.db.exec("ALTER TABLE facts ADD COLUMN valid_to TEXT");
    }
  }

  /** Normalize an entity name and resolve through the alias table. */
  resolveEntity(raw: string): string {
    const name = raw.trim().toLowerCase();
    const row = this.db
      .prepare("SELECT canonical FROM entities WHERE name = ?")
      .get(name) as { canonical: string } | undefined;
    return row?.canonical ?? name;
  }

  /** Register an entity (idempotent). */
  touchEntity(raw: string): string {
    const name = raw.trim().toLowerCase();
    this.db
      .prepare(
        "INSERT INTO entities (name, canonical) VALUES (?, ?) ON CONFLICT(name) DO NOTHING",
      )
      .run(name, name);
    return name;
  }

  /** Record that `alias` refers to the same entity as `canonical`. */
  addAlias(alias: string, canonical: string): void {
    const a = alias.trim().toLowerCase();
    const c = this.resolveEntity(canonical);
    this.db
      .prepare(
        "INSERT INTO entities (name, canonical) VALUES (?, ?) " +
          "ON CONFLICT(name) DO UPDATE SET canonical = excluded.canonical",
      )
      .run(a, c);
  }

  insertFact(f: Omit<Fact, "id" | "createdAt">): number {
    const subject = this.touchEntity(f.subject);
    const object = this.touchEntity(f.object);
    const res = this.db
      .prepare(
        `INSERT INTO facts (subject, relation, object, source_doc, evidence_quote, span_start, span_end, confidence, extractor, valid_from, valid_to)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(subject, relation, object, source_doc) DO UPDATE SET
           confidence = MAX(confidence, excluded.confidence),
           valid_from = excluded.valid_from,
           valid_to = excluded.valid_to`,
      )
      .run(
        subject,
        f.relation,
        object,
        f.sourceDoc,
        f.evidenceQuote,
        f.spanStart,
        f.spanEnd,
        f.confidence,
        f.extractor,
        f.validFrom,
        f.validTo,
      );
    return Number(res.lastInsertRowid);
  }

  addConstraint(relation: string, type: Constraint["type"] = "functional"): void {
    this.db
      .prepare(
        "INSERT INTO constraints (type, relation) VALUES (?, ?) ON CONFLICT(relation) DO NOTHING",
      )
      .run(type, relation);
  }

  constraints(): Constraint[] {
    return this.db.prepare("SELECT * FROM constraints ORDER BY id").all() as Constraint[];
  }

  /** Fetch facts matching a goal pattern; "?"-prefixed terms match anything. */
  matchFacts(goal: Atom): Fact[] {
    const where: string[] = [];
    const params: string[] = [];
    if (!goal.subject.startsWith("?")) {
      where.push("subject = ?");
      params.push(this.resolveEntity(goal.subject));
    }
    if (!goal.relation.startsWith("?")) {
      where.push("relation = ?");
      params.push(goal.relation);
    }
    if (!goal.object.startsWith("?")) {
      where.push("object = ?");
      params.push(this.resolveEntity(goal.object));
    }
    const sql =
      "SELECT * FROM facts" + (where.length ? ` WHERE ${where.join(" AND ")}` : "");
    return (this.db.prepare(sql).all(...params) as FactRow[]).map(rowToFact);
  }

  insertRule(r: Omit<Rule, "id" | "createdAt">): number {
    const res = this.db
      .prepare(
        `INSERT INTO rules (name, head, body, confidence, origin, status)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(name) DO UPDATE SET
           head = excluded.head, body = excluded.body,
           confidence = excluded.confidence, origin = excluded.origin,
           status = excluded.status`,
      )
      .run(
        r.name,
        JSON.stringify(r.head),
        JSON.stringify(r.body),
        r.confidence,
        r.origin,
        r.status,
      );
    return Number(res.lastInsertRowid);
  }

  activeRules(): Rule[] {
    return (
      this.db
        .prepare("SELECT * FROM rules WHERE status = 'active'")
        .all() as RuleRow[]
    ).map(rowToRule);
  }

  allRules(): Rule[] {
    return (
      this.db.prepare("SELECT * FROM rules ORDER BY id").all() as RuleRow[]
    ).map(rowToRule);
  }

  setRuleStatus(id: number, status: Rule["status"]): void {
    this.db.prepare("UPDATE rules SET status = ? WHERE id = ?").run(status, id);
  }

  recordLineage(
    ruleId: number,
    event: string,
    detail?: unknown,
    parentId?: number,
  ): void {
    this.db
      .prepare(
        "INSERT INTO rule_lineage (rule_id, parent_id, event, detail) VALUES (?, ?, ?, ?)",
      )
      .run(ruleId, parentId ?? null, event, detail === undefined ? null : JSON.stringify(detail));
  }

  lineage(): LineageEvent[] {
    return (
      this.db
        .prepare(
          `SELECT l.rule_id, r.name AS rule_name, l.parent_id, l.event, l.detail, l.created_at
           FROM rule_lineage l JOIN rules r ON r.id = l.rule_id ORDER BY l.rowid`,
        )
        .all() as Array<{
        rule_id: number;
        rule_name: string;
        parent_id: number | null;
        event: string;
        detail: string | null;
        created_at: string;
      }>
    ).map((r) => ({
      ruleId: r.rule_id,
      ruleName: r.rule_name,
      parentId: r.parent_id,
      event: r.event,
      detail: r.detail === null ? null : (JSON.parse(r.detail) as unknown),
      createdAt: r.created_at,
    }));
  }

  insertEvalQuestion(goal: Atom, expected: Bindings[], sourceDoc?: string): number {
    const res = this.db
      .prepare("INSERT INTO eval_questions (goal, expected, source_doc) VALUES (?, ?, ?)")
      .run(JSON.stringify(goal), JSON.stringify(expected), sourceDoc ?? null);
    return Number(res.lastInsertRowid);
  }

  evalQuestions(): EvalQuestion[] {
    return (
      this.db.prepare("SELECT * FROM eval_questions ORDER BY id").all() as Array<{
        id: number;
        goal: string;
        expected: string;
        source_doc: string | null;
      }>
    ).map((r) => ({
      id: r.id,
      goal: JSON.parse(r.goal) as Atom,
      expected: JSON.parse(r.expected) as Bindings[],
      sourceDoc: r.source_doc,
    }));
  }

  clearEvalQuestions(): void {
    this.db.prepare("DELETE FROM eval_questions").run();
  }

  factCount(): number {
    const row = this.db.prepare("SELECT COUNT(*) AS n FROM facts").get() as {
      n: number;
    };
    return row.n;
  }

  allFacts(): Fact[] {
    return (
      this.db.prepare("SELECT * FROM facts ORDER BY id").all() as FactRow[]
    ).map(rowToFact);
  }

  close(): void {
    this.db.close();
  }
}

interface FactRow {
  id: number;
  subject: string;
  relation: string;
  object: string;
  source_doc: string | null;
  evidence_quote: string | null;
  span_start: number | null;
  span_end: number | null;
  confidence: number;
  extractor: string;
  valid_from: string | null;
  valid_to: string | null;
  created_at: string;
}

interface RuleRow {
  id: number;
  name: string;
  head: string;
  body: string;
  confidence: number;
  origin: string;
  status: string;
  created_at: string;
}

function rowToFact(r: FactRow): Fact {
  return {
    id: r.id,
    subject: r.subject,
    relation: r.relation,
    object: r.object,
    sourceDoc: r.source_doc,
    evidenceQuote: r.evidence_quote,
    spanStart: r.span_start,
    spanEnd: r.span_end,
    confidence: r.confidence,
    extractor: r.extractor,
    validFrom: r.valid_from,
    validTo: r.valid_to,
    createdAt: r.created_at,
  };
}

function rowToRule(r: RuleRow): Rule {
  return {
    id: r.id,
    name: r.name,
    head: JSON.parse(r.head) as Rule["head"],
    body: JSON.parse(r.body) as Rule["body"],
    confidence: r.confidence,
    origin: r.origin,
    status: r.status as Rule["status"],
    createdAt: r.created_at,
  };
}
