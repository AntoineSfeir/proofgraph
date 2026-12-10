import { useEffect, useState } from "react";
import { fetchCheck } from "../api";
import type { Contradiction, DocFocus } from "../types";
import ProofTree from "./ProofTree";

interface Props {
  onOpenSource: (focus: DocFocus) => void;
  onClose: () => void;
}

/**
 * The consistency report: every functional constraint, swept against the
 * full deductive closure. A contradiction arrives with the complete proof
 * of each conflicting claim, so the bad extraction or rule is one click away.
 */
export default function CheckPanel({ onOpenSource, onClose }: Props) {
  const [constraints, setConstraints] = useState<number | null>(null);
  const [contradictions, setContradictions] = useState<Contradiction[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchCheck()
      .then((d) => {
        setConstraints(d.constraints);
        setContradictions(d.contradictions);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  return (
    <div className="flex h-full flex-col bg-surface">
      <div className="flex items-center justify-between gap-2 border-b border-hair px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
            consistency
          </span>
          {constraints !== null && (
            <span className="text-[11px] text-dim">
              {constraints} constraint{constraints === 1 ? "" : "s"} checked
            </span>
          )}
        </div>
        <button
          onClick={onClose}
          aria-label="Close consistency panel"
          className="rounded-md px-2 py-1 text-xs text-muted transition-colors hover:bg-raised hover:text-fg"
        >
          ✕
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {error && (
          <div className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 font-sans text-xs text-danger">
            {error}
          </div>
        )}
        {constraints !== null && contradictions.length === 0 && !error && (
          <div className="mt-6 text-center font-sans text-[12.5px] leading-relaxed text-muted">
            <div className="mb-1 text-[20px] text-proof">✓</div>
            no contradictions
            <div className="mt-1 text-dim">
              every functional constraint holds across everything the graph
              can derive — the knowledge is consistent with itself
            </div>
          </div>
        )}
        {contradictions.map((c, i) => (
          <div
            key={i}
            className="fade-up mb-3 overflow-hidden rounded-xl border border-danger/40"
          >
            <div className="border-b border-danger/30 bg-danger/10 px-3 py-2 font-sans text-[12px] text-danger">
              <span className="font-semibold">{c.subject}</span>{" "}
              {c.relation.replaceAll("_", " ")} →{" "}
              <span className="font-semibold">{c.objects.join(" AND ")}</span>{" "}
              at overlapping times
            </div>
            <div className="space-y-3 p-3">
              {c.proofs.map((p, j) => (
                <ProofTree key={j} node={p} onOpenSource={onOpenSource} activeSource={null} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
