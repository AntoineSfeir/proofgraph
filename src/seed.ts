/**
 * Offline demo seed: inserts the facts an extraction run would produce from the
 * sample corpus, with evidence quotes located in the real documents so source
 * highlighting works end-to-end without API credentials.
 *
 * When real extraction runs, it replaces nothing — same UNIQUE key, so facts
 * simply upsert.
 */

import { readFileSync } from "node:fs";
import type { Store } from "./db.js";
import { locateQuote } from "./verify.js";

interface Seed {
  subject: string;
  relation: string;
  object: string;
  doc: string;
  quote: string;
  confidence: number;
}

const SEEDS: Seed[] = [
  {
    subject: "meridian audio group",
    relation: "acquired",
    object: "copper wire records",
    doc: "corpus/sample/scene-report.md",
    quote: "Meridian Audio Group acquired Copper Wire Records in March",
    confidence: 1.0,
  },
  {
    subject: "meridian audio group",
    relation: "based_in",
    object: "new orleans",
    doc: "corpus/sample/scene-report.md",
    quote: "Meridian Audio Group is based in New Orleans",
    confidence: 1.0,
  },
  {
    subject: "velvet antenna",
    relation: "signed_to",
    object: "copper wire records",
    doc: "corpus/sample/scene-report.md",
    quote: "Velvet Antenna is signed to Copper Wire Records",
    confidence: 1.0,
  },
  {
    subject: "velvet antenna",
    relation: "performs_at",
    object: "saturn lounge",
    doc: "corpus/sample/scene-report.md",
    quote: "Velvet Antenna performs at the Saturn Lounge every second Friday",
    confidence: 0.95,
  },
  {
    subject: "saturn lounge",
    relation: "located_in",
    object: "lafayette",
    doc: "corpus/sample/scene-report.md",
    quote: "The Saturn Lounge is located in Lafayette",
    confidence: 1.0,
  },
  {
    subject: "ramona quave",
    relation: "member_of",
    object: "velvet antenna",
    doc: "corpus/sample/profile-ramona.md",
    quote: "Ramona Quave is a member of Velvet Antenna",
    confidence: 1.0,
  },
  {
    subject: "ramona quave",
    relation: "manages",
    object: "hollow palms",
    doc: "corpus/sample/profile-ramona.md",
    quote: "she manages Hollow Palms",
    confidence: 0.9,
  },
  {
    subject: "hollow palms",
    relation: "signed_to",
    object: "copper wire records",
    doc: "corpus/sample/profile-ramona.md",
    quote: "Hollow Palms is signed to Copper Wire Records",
    confidence: 1.0,
  },
];

export function seedDemo(store: Store, repoRoot: URL): number {
  let inserted = 0;
  for (const s of SEEDS) {
    const text = readFileSync(new URL(s.doc, repoRoot), "utf8");
    const span = locateQuote(text, s.quote);
    if (!span) {
      throw new Error(`Seed quote not found in ${s.doc}: "${s.quote}"`);
    }
    store.insertFact({
      subject: s.subject,
      relation: s.relation,
      object: s.object,
      sourceDoc: s.doc,
      evidenceQuote: s.quote,
      spanStart: span.start,
      spanEnd: span.end,
      confidence: s.confidence,
      extractor: "seed",
    });
    inserted += 1;
  }
  return inserted;
}
