#!/usr/bin/env node
/**
 * ProofGraph CLI.
 *
 *   proofgraph ingest <domain.json> <doc.md> [...more docs]   extract + verify + store
 *   proofgraph load-rules <rules.json>                        load/replace rules by name
 *   proofgraph ask "<subject> <relation> <object>"            prove a goal ("?x" = variable)
 *   proofgraph facts                                          list stored facts
 *   proofgraph alias <name> <canonical>                       merge an entity alias
 *   proofgraph stats                                          counts
 *
 * Database path: PROOFGRAPH_DB env var, default ./proofgraph.db
 */

import { readFileSync } from "node:fs";
import { Store } from "./db.js";
import { Chainer, renderProof } from "./reason/chainer.js";
import { extractDocument } from "./extract.js";
import type { Atom, DomainConfig, Rule } from "./types.js";

const DB_PATH = process.env.PROOFGRAPH_DB ?? "proofgraph.db";

function parseGoal(input: string): Atom {
  const parts = input.trim().split(/\s+/);
  if (parts.length !== 3) {
    throw new Error(
      `Goal must be three terms: "<subject> <relation> <object>", got: "${input}"`,
    );
  }
  // Underscores stand for spaces in entity names: velvet_antenna → "velvet antenna".
  // Relations keep their underscores (signed_to stays signed_to).
  const entity = (t: string) => (t.startsWith("?") ? t : t.replaceAll("_", " "));
  const [subject, relation, object] = parts as [string, string, string];
  return { subject: entity(subject), relation, object: entity(object) };
}

async function main(): Promise<void> {
  const [, , command, ...args] = process.argv;
  const store = new Store(DB_PATH);

  try {
    switch (command) {
      case "ingest": {
        const [domainPath, ...docs] = args;
        if (!domainPath || docs.length === 0) {
          throw new Error("usage: proofgraph ingest <domain.json> <doc> [...docs]");
        }
        const domain = JSON.parse(readFileSync(domainPath, "utf8")) as DomainConfig;
        for (const doc of docs) {
          const text = readFileSync(doc, "utf8");
          process.stdout.write(`Extracting ${doc} ... `);
          const result = await extractDocument(store, domain, doc, text);
          console.log(`${result.accepted} accepted, ${result.rejected.length} rejected`);
          for (const r of result.rejected) {
            console.log(`  ✗ ${r.triple} — ${r.reason}`);
          }
        }
        break;
      }

      case "load-rules": {
        const [rulesPath] = args;
        if (!rulesPath) throw new Error("usage: proofgraph load-rules <rules.json>");
        const raw = JSON.parse(readFileSync(rulesPath, "utf8")) as Array<
          Pick<Rule, "name" | "head" | "body" | "confidence">
        >;
        for (const r of raw) {
          store.insertRule({
            name: r.name,
            head: r.head,
            body: r.body,
            confidence: r.confidence,
            origin: "hand",
            status: "active",
          });
        }
        console.log(`Loaded ${raw.length} rules.`);
        break;
      }

      case "ask": {
        const goalInput = args.join(" ");
        const goal = parseGoal(goalInput);
        const chainer = new Chainer(store);
        const answers = chainer.query(goal);
        if (answers.length === 0) {
          console.log("No proof found. (ProofGraph doesn't guess.)");
          break;
        }
        for (const answer of answers) {
          const bound = Object.entries(answer.bindings)
            .map(([v, val]) => `${v} = ${val}`)
            .join(", ");
          console.log(`\nAnswer${bound ? `: ${bound}` : ""}  (confidence ${answer.proof.confidence.toFixed(2)})`);
          console.log(renderProof(answer.proof, 1));
        }
        break;
      }

      case "facts": {
        for (const f of store.allFacts()) {
          const src = f.sourceDoc ? ` ← ${f.sourceDoc}[${f.spanStart}..${f.spanEnd}]` : "";
          console.log(
            `#${f.id} (${f.subject}, ${f.relation}, ${f.object}) [${f.confidence.toFixed(2)}]${src}`,
          );
        }
        break;
      }

      case "alias": {
        const [alias, canonical] = args;
        if (!alias || !canonical) throw new Error("usage: proofgraph alias <name> <canonical>");
        store.addAlias(alias, canonical);
        console.log(`"${alias}" now resolves to "${store.resolveEntity(alias)}".`);
        break;
      }

      case "seed-demo": {
        const { seedDemo } = await import("./seed.js");
        const n = seedDemo(store, new URL("..", import.meta.url));
        console.log(`Seeded ${n} demo facts with verified spans.`);
        break;
      }

      case "stats": {
        console.log(`facts: ${store.factCount()}`);
        console.log(`rules: ${store.activeRules().length} active`);
        break;
      }

      default:
        console.log(
          [
            "proofgraph — facts trace to sources, rules trace to evidence",
            "",
            "  ingest <domain.json> <doc> [...docs]",
            "  load-rules <rules.json>",
            '  ask "<subject> <relation> <object>"   (terms starting with ? are variables)',
            "  facts",
            "  alias <name> <canonical>",
            "  seed-demo        (offline demo facts, no API needed)",
            "  stats",
          ].join("\n"),
        );
    }
  } finally {
    store.close();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
