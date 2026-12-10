import type { Atom } from "./types.js";

/**
 * Parse "subject relation object" into an Atom.
 * Underscores stand for spaces in entity names (velvet_antenna → "velvet antenna");
 * relations keep their underscores (signed_to stays signed_to).
 * Terms starting with "?" are variables.
 */
export function parseGoal(input: string): Atom {
  const parts = input.trim().split(/\s+/);
  if (parts.length !== 3) {
    throw new Error(`Goal must be three terms: "<subject> <relation> <object>", got: "${input}"`);
  }
  const entity = (t: string) => (t.startsWith("?") ? t : t.replaceAll("_", " "));
  const [subject, relation, object] = parts as [string, string, string];
  return { subject: entity(subject), relation, object: entity(object) };
}
