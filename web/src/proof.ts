import type { ProofNode } from "./types";

export interface ProofHighlight {
  factIds: Set<number>;
  entities: Set<string>;
  /** Fact ids in depth-first proof order — the order the reasoning traverses them. */
  order: number[];
}

/** Collect every fact id and entity a proof tree touches, for graph highlighting. */
export function collectHighlight(node: ProofNode, acc?: ProofHighlight): ProofHighlight {
  const out =
    acc ?? { factIds: new Set<number>(), entities: new Set<string>(), order: [] };
  out.entities.add(node.goal.subject);
  out.entities.add(node.goal.object);
  if (node.fact && !out.factIds.has(node.fact.id)) {
    out.factIds.add(node.fact.id);
    out.order.push(node.fact.id);
  }
  for (const child of node.children ?? []) collectHighlight(child, out);
  return out;
}
