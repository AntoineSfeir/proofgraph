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
import { parseGoal } from "./goal.js";
import type { DomainConfig, Rule } from "./types.js";

const DB_PATH = process.env.PROOFGRAPH_DB ?? "proofgraph.db";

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

      case "load-evals": {
        const [evalsPath] = args;
        if (!evalsPath) throw new Error("usage: proofgraph load-evals <evals.json>");
        const raw = JSON.parse(readFileSync(evalsPath, "utf8")) as Array<{
          goal: string;
          expected: Record<string, string>[];
        }>;
        store.clearEvalQuestions();
        for (const q of raw) {
          const expected = q.expected.map((b) =>
            Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.replaceAll("_", " ")])),
          );
          store.insertEvalQuestion(parseGoal(q.goal), expected);
        }
        console.log(`Loaded ${raw.length} eval questions.`);
        break;
      }

      case "eval": {
        const { benchmark } = await import("./evolve/benchmark.js");
        const questions = store.evalQuestions();
        const result = benchmark(store, questions, store.activeRules());
        console.log(
          `correct ${result.correct}/${result.expectedTotal} · spurious ${result.spurious} · rules ${store.activeRules().length}`,
        );
        for (const q of result.perQuestion) {
          const question = questions.find((x) => x.id === q.questionId);
          const g = question ? `${question.goal.subject} ${question.goal.relation} ${question.goal.object}` : `#${q.questionId}`;
          console.log(
            `  ${q.found === q.expected && q.spurious === 0 ? "✓" : "✗"} ${g}  (${q.found}/${q.expected}${q.spurious ? `, ${q.spurious} spurious` : ""})`,
          );
        }
        break;
      }

      case "evolve": {
        const { evolve } = await import("./evolve/evolve.js");
        const useLLM = args.includes("--llm");
        let proposer;
        if (useLLM) {
          const { proposeWithLLM } = await import("./evolve/propose.js");
          const proposals = await proposeWithLLM(store, new Set());
          console.log(`LLM proposed ${proposals.length} candidate rules.`);
          proposer = () => proposals;
        }
        const report = evolve(store, { proposer });
        for (const g of report.generations) {
          const acc = g.accepted
            ? `accepted ${g.accepted.name} (${g.accepted.shape}) → ${g.afterAccept?.correct}/${g.afterAccept?.expectedTotal} correct`
            : "no candidate survived the gate";
          console.log(`gen ${g.generation}: scored ${g.candidatesScored} candidates · ${acc}`);
          for (const miss of g.nearMisses.slice(0, 5)) {
            console.log(
              `    rejected ${miss.candidate.name}: +correct but ${miss.result.spurious} spurious`,
            );
          }
        }
        console.log(
          `evolution: ${report.before.correct}/${report.before.expectedTotal} → ${report.after.correct}/${report.after.expectedTotal} correct, ${report.after.spurious} spurious`,
        );
        break;
      }

      case "lineage": {
        const rules = store.allRules();
        const events = store.lineage();
        for (const r of rules) {
          const bodyStr = r.body
            .map((a) => `${a.subject} ${a.relation} ${a.object}`)
            .join(" ∧ ");
          console.log(
            `${r.status === "active" ? "●" : "○"} ${r.name} [${r.status}, ${r.origin}] ${r.head.subject} ${r.head.relation} ${r.head.object} :- ${bodyStr}`,
          );
          for (const e of events.filter((x) => x.ruleId === r.id)) {
            console.log(`    ${e.createdAt} ${e.event} ${e.detail ? JSON.stringify(e.detail) : ""}`);
          }
        }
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
            "  load-evals <evals.json>",
            "  eval             (score active rules against the eval set)",
            "  evolve [--llm]   (propose rules, keep what provably helps)",
            "  lineage          (every rule's history: proposed/validated/activated/rejected)",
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
