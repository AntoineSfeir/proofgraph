/**
 * LLM extraction lane. The model's only job is to fill in triples against a
 * fixed relation schema, each with a verbatim supporting quote. It never
 * invents relation types, and any triple whose quote can't be located in the
 * source is rejected (see verify.ts).
 */

import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { Store } from "./db.js";
import type { DomainConfig, ExtractionResult } from "./types.js";
import { locateQuote } from "./verify.js";

const MODEL = process.env.PROOFGRAPH_MODEL ?? "claude-opus-5-5";

const TripleSchema = z.object({
  subject: z.string().describe("The subject entity, as named in the text"),
  relation: z.string().describe("One of the allowed relation names, exactly"),
  object: z.string().describe("The object entity or value, as named in the text"),
  evidence_quote: z
    .string()
    .describe(
      "A short VERBATIM quote from the document that states this fact. Copy it exactly, character for character.",
    ),
  confidence: z
    .number()
    .min(0)
    .max(1)
    .describe("How directly the quote states the fact: 1.0 explicit, lower if inferred"),
  valid_from: z
    .string()
    .nullable()
    .describe("ISO date (YYYY-MM-DD) the fact became true, if the text states it; else null"),
  valid_to: z
    .string()
    .nullable()
    .describe("ISO date the fact stopped being true, if the text states it; else null"),
});

const ExtractionSchema = z.object({
  triples: z.array(TripleSchema),
});

function systemPrompt(domain: DomainConfig): string {
  const relations = domain.relations
    .map((r) => `- ${r.name}: ${r.description}`)
    .join("\n");
  return `You extract knowledge-graph triples from documents in the domain: ${domain.description}

Allowed relations (use these names EXACTLY, no others):
${relations}

Rules:
- Extract only facts the text actually states. Do not use outside knowledge.
- Every triple needs a short verbatim evidence quote copied exactly from the document. Triples with inexact quotes are discarded.
- Name entities exactly as the document's most complete mention of them (e.g. "Meridian Audio Group", not "the company").
- If a fact doesn't fit any allowed relation, skip it.
- When the text gives timing ("in March", "since 2024", "until last year"), fill valid_from/valid_to with ISO dates; otherwise leave them null.
- EVENTS: when a happening involves three or more things (who, where, when, with whom), do not force it into one triple. Mint an event entity named "show:<venue-slug>-<date>" (or "event:<slug>") and emit one triple per role (headlined/opened/held_at/held_on), each with its own quote.`;
}

export async function extractDocument(
  store: Store,
  domain: DomainConfig,
  docPath: string,
  docText: string,
): Promise<ExtractionResult> {
  const client = new Anthropic();

  const response = await client.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    system: systemPrompt(domain),
    messages: [
      {
        role: "user",
        content: `Extract triples from this document:\n\n<document>\n${docText}\n</document>`,
      },
    ],
    output_config: {
      format: zodOutputFormat(ExtractionSchema),
    },
  });

  if (response.stop_reason === "refusal") {
    throw new Error(
      `Extraction refused by safety classifier: ${response.stop_details?.explanation ?? "no detail"}`,
    );
  }
  const parsed = response.parsed_output;
  if (!parsed) {
    throw new Error("Extraction returned no parseable output");
  }

  const allowed = new Set(domain.relations.map((r) => r.name));
  const result: ExtractionResult = { accepted: 0, rejected: [] };

  for (const t of parsed.triples) {
    const label = `(${t.subject}, ${t.relation}, ${t.object})`;
    if (!allowed.has(t.relation)) {
      result.rejected.push({ triple: label, reason: `unknown relation "${t.relation}"` });
      continue;
    }
    const span = locateQuote(docText, t.evidence_quote);
    if (!span) {
      result.rejected.push({ triple: label, reason: "evidence quote not found in source" });
      continue;
    }
    store.insertFact({
      subject: t.subject,
      relation: t.relation,
      object: t.object,
      sourceDoc: docPath,
      evidenceQuote: t.evidence_quote.trim(),
      spanStart: span.start,
      spanEnd: span.end,
      confidence: t.confidence,
      extractor: MODEL,
      validFrom: t.valid_from,
      validTo: t.valid_to,
    });
    result.accepted += 1;
  }
  return result;
}
