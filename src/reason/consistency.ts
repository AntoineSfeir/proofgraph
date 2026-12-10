/**
 * Contradiction sweep: for every functional constraint ("a subject has at
 * most one object for this relation at any one time"), derive everything the
 * graph plus rules can conclude and flag subjects with conflicting objects
 * whose validity intervals overlap. Each side of a conflict arrives with its
 * full proof, so a contradiction points directly at the extraction or rule
 * that caused it.
 */

import { Chainer, intersect } from "./chainer.js";
import type { Store } from "../db.js";
import type { Answer, Contradiction, Rule } from "../types.js";

export function sweep(store: Store, rules?: Rule[]): Contradiction[] {
  const out: Contradiction[] = [];

  for (const c of store.constraints()) {
    if (c.type !== "functional") continue;
    const chainer = new Chainer(store, rules);
    const answers = chainer.query({ subject: "?s", relation: c.relation, object: "?o" });

    const bySubject = new Map<string, Answer[]>();
    for (const a of answers) {
      const s = a.bindings["?s"];
      const o = a.bindings["?o"];
      if (s === undefined || o === undefined) continue;
      const list = bySubject.get(s) ?? [];
      list.push(a);
      bySubject.set(s, list);
    }

    for (const [subject, list] of bySubject) {
      const conflicting: Answer[] = [];
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const a = list[i]!;
          const b = list[j]!;
          if (a.bindings["?o"] === b.bindings["?o"]) continue;
          // Only a contradiction if both claims hold at the same time.
          if (intersect(a.interval, b.interval) === null) continue;
          if (!conflicting.includes(a)) conflicting.push(a);
          if (!conflicting.includes(b)) conflicting.push(b);
        }
      }
      if (conflicting.length > 0) {
        out.push({
          relation: c.relation,
          subject,
          objects: conflicting.map((a) => a.bindings["?o"] ?? "?"),
          proofs: conflicting.map((a) => a.proof),
        });
      }
    }
  }

  return out;
}
