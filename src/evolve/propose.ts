/**
 * LLM rule proposer. The model sees the relation vocabulary, a sample of
 * facts, and the SHAPES of eval goals (never their expected answers — that
 * would invite objective hacking). It proposes candidate Horn rules; the
 * empirical gate in evolve.ts decides their fate exactly as it does for
 * mined candidates.
 */

import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { Store } from "../db.js";
import { signature, type CandidateRule } from "./mine.js";

const MODEL = process.env.PROOFGRAPH_MODEL ?? "claude-opus-5-5";

const AtomSchema = z.object({
  subject: z.string().describe('A variable like "?x" or a constant entity'),
  relation: z.string().describe("A relation name from the vocabulary, exactly"),
  object: z.string().describe('A variable like "?z" or a constant entity'),
});

const ProposalSchema = z.object({
  rules: z.array(
    z.object({
      name: z.string().describe("short snake_case rule name"),
      head: AtomSchema,
      body: z.array(AtomSchema).min(1).max(3),
      confidence: z.number().min(0).max(1).describe("how often this rule should hold in the world"),
      rationale: z.string().describe("one sentence: why this rule is plausible"),
    }),
  ),
});

export async function proposeWithLLM(store: Store, known: Set<string>): Promise<CandidateRule[]> {
  const client = new Anthropic();
  const facts = store.allFacts().slice(0, 50);
  const relations = [...new Set(facts.map((f) => f.relation))];
  const goalShapes = [...new Set(store.evalQuestions().map((q) => q.goal.relation))];
  const existing = store.activeRules();

  const response = await client.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    system: `You propose candidate Horn rules for a knowledge graph. Your proposals will be validated empirically against held-out questions; you never assert truth, only plausible hypotheses. Propose rules that could derive relations of these kinds: ${goalShapes.join(", ")}. Use only relations from the vocabulary. Prefer variables (?x, ?y, ?z) over constants. Do not repeat existing rules.`,
    messages: [
      {
        role: "user",
        content: [
          `Relation vocabulary: ${relations.join(", ")}`,
          ``,
          `Sample facts:`,
          ...facts.map((f) => `(${f.subject}, ${f.relation}, ${f.object})`),
          ``,
          `Existing active rules:`,
          ...existing.map(
            (r) =>
              `${r.name}: ${JSON.stringify(r.head)} :- ${r.body.map((b) => JSON.stringify(b)).join(", ")}`,
          ),
          ``,
          `Propose up to 10 candidate rules.`,
        ].join("\n"),
      },
    ],
    output_config: { format: zodOutputFormat(ProposalSchema) },
  });

  if (response.stop_reason === "refusal") {
    throw new Error(
      `Proposal refused by safety classifier: ${response.stop_details?.explanation ?? "no detail"}`,
    );
  }
  const parsed = response.parsed_output;
  if (!parsed) throw new Error("Proposer returned no parseable output");

  const out: CandidateRule[] = [];
  for (const r of parsed.rules) {
    const sig = signature(r.head, r.body);
    if (known.has(sig)) continue;
    known.add(sig);
    out.push({
      name: r.name,
      head: r.head,
      body: r.body,
      confidence: r.confidence,
      shape: "chain", // shape tag is informational; LLM rules keep their own structure
    });
  }
  return out;
}
