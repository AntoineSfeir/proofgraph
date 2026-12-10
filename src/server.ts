/**
 * ProofGraph API server — a thin HTTP layer over the store and the chainer.
 * Binds to localhost only. The Vite dev server proxies /api here.
 *
 *   GET  /api/graph          nodes + links derived from stored facts
 *   GET  /api/rules          active rules
 *   POST /api/ask            { goal: "<s> <r> <o>" } → answers with proof trees
 *   GET  /api/doc?path=...   source document text (corpus files only)
 */

import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { Store } from "./db.js";
import { Chainer } from "./reason/chainer.js";
import { parseGoal } from "./goal.js";

const PORT = Number(process.env.PROOFGRAPH_PORT ?? 4321);
const DB_PATH = process.env.PROOFGRAPH_DB ?? "proofgraph.db";
const REPO_ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const CORPUS_ROOT = resolve(REPO_ROOT, "corpus");

const store = new Store(DB_PATH);

function json(res: import("node:http").ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json",
    "content-length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

function buildGraph(): {
  nodes: { id: string; degree: number }[];
  links: { source: string; target: string; relation: string; factId: number; confidence: number }[];
} {
  const degree = new Map<string, number>();
  const links = store.allFacts().map((f) => {
    degree.set(f.subject, (degree.get(f.subject) ?? 0) + 1);
    degree.set(f.object, (degree.get(f.object) ?? 0) + 1);
    return {
      source: f.subject,
      target: f.object,
      relation: f.relation,
      factId: f.id,
      confidence: f.confidence,
    };
  });
  const nodes = [...degree.entries()].map(([id, d]) => ({ id, degree: d }));
  return { nodes, links };
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://localhost:${PORT}`);
  try {
    if (req.method === "GET" && url.pathname === "/api/graph") {
      return json(res, 200, buildGraph());
    }

    if (req.method === "GET" && url.pathname === "/api/rules") {
      return json(res, 200, { rules: store.activeRules() });
    }

    if (req.method === "GET" && url.pathname === "/api/lineage") {
      return json(res, 200, { rules: store.allRules(), events: store.lineage() });
    }

    if (req.method === "GET" && url.pathname === "/api/vocab") {
      // Entities from facts; relations from facts plus what active rules can derive.
      const entities = new Set<string>();
      const relations = new Set<string>();
      for (const f of store.allFacts()) {
        entities.add(f.subject);
        entities.add(f.object);
        relations.add(f.relation);
      }
      for (const r of store.activeRules()) relations.add(r.head.relation);
      return json(res, 200, {
        entities: [...entities].sort(),
        relations: [...relations].sort(),
        docs: [...new Set(store.allFacts().map((f) => f.sourceDoc).filter(Boolean))],
      });
    }

    if (req.method === "GET" && url.pathname === "/api/doc") {
      const rel = url.searchParams.get("path") ?? "";
      const abs = resolve(REPO_ROOT, rel);
      if (abs !== CORPUS_ROOT && !abs.startsWith(CORPUS_ROOT + sep)) {
        return json(res, 403, { error: "only corpus documents are served" });
      }
      const text = readFileSync(abs, "utf8");
      return json(res, 200, { path: rel, text });
    }

    if (req.method === "POST" && url.pathname === "/api/ask") {
      let body = "";
      req.on("data", (chunk: Buffer) => (body += chunk.toString("utf8")));
      req.on("end", () => {
        try {
          const { goal, at } = JSON.parse(body) as { goal: string; at?: string | null };
          const chainer = new Chainer(store);
          const parsed = parseGoal(goal);
          const answers = chainer.query(parsed, { at: at ?? null });
          // When nothing is provable, say what evidence would complete a proof.
          const missing = answers.length === 0 ? chainer.abduce(parsed, { at: at ?? null }) : [];
          json(res, 200, { answers, missing });
        } catch (err) {
          json(res, 400, { error: err instanceof Error ? err.message : String(err) });
        }
      });
      return;
    }

    json(res, 404, { error: "not found" });
  } catch (err) {
    json(res, 500, { error: err instanceof Error ? err.message : String(err) });
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`ProofGraph API on http://127.0.0.1:${PORT} (db: ${DB_PATH})`);
});
