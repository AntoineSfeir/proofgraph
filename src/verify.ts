/**
 * Provenance verification: a triple is only accepted if its evidence quote
 * can be located verbatim (modulo whitespace) in the source document.
 * Unlocatable evidence means the extractor hallucinated — the triple is rejected.
 */

export interface Span {
  start: number;
  end: number;
}

/** Find `quote` in `doc`. Exact match first, then a whitespace-normalized scan. */
export function locateQuote(doc: string, quote: string): Span | null {
  const trimmed = quote.trim();
  if (trimmed.length === 0) return null;

  const exact = doc.indexOf(trimmed);
  if (exact !== -1) return { start: exact, end: exact + trimmed.length };

  // Whitespace-tolerant: collapse runs of whitespace on both sides and map back.
  const pattern = trimmed
    .split(/\s+/)
    .map(escapeRegExp)
    .join("\\s+");
  try {
    const re = new RegExp(pattern);
    const m = re.exec(doc);
    if (m && m.index !== undefined) {
      return { start: m.index, end: m.index + m[0].length };
    }
  } catch {
    // An unparseable pattern just means no match.
  }
  return null;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
