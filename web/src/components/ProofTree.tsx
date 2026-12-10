import type { DocFocus, ProofNode } from "../types";

interface Props {
  node: ProofNode;
  depth?: number;
  onOpenSource: (focus: DocFocus) => void;
  activeSource: DocFocus | null;
}

/**
 * Recursive proof-tree inspector. Rule applications nest with guide lines;
 * fact leaves carry their evidence quote and open the source at the exact span.
 */
export default function ProofTree({ node, depth = 0, onOpenSource, activeSource }: Props) {
  const goal = `${node.goal.subject} ${node.goal.relation} ${node.goal.object}`;
  const conf = node.confidence.toFixed(2);

  if (node.fact) {
    const f = node.fact;
    const hasSource = f.sourceDoc !== null && f.spanStart !== null && f.spanEnd !== null;
    const isActive =
      hasSource &&
      activeSource?.path === f.sourceDoc &&
      activeSource?.start === f.spanStart;
    return (
      <div className="mt-2">
        <div className="flex items-start gap-2">
          <span className="mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full bg-proof" />
          <div className="min-w-0 flex-1">
            <div className="text-[12.5px] leading-snug text-fg">
              {goal} <span className="tabular-nums text-dim">[{conf}]</span>
              {(node.interval.from || node.interval.to) && (
                <span className="ml-1.5 text-[10px] tabular-nums text-dim">
                  {node.interval.from ?? "…"}→{node.interval.to ?? ""}
                </span>
              )}
            </div>
            {hasSource ? (
              <button
                onClick={() =>
                  onOpenSource({ path: f.sourceDoc!, start: f.spanStart!, end: f.spanEnd! })
                }
                className={`mt-1 block w-full rounded-md border-l-2 px-2.5 py-1.5 text-left text-[12px] leading-snug transition-colors ${
                  isActive
                    ? "border-select bg-select/10 text-fg"
                    : "border-line bg-raised/70 text-muted hover:border-select/70 hover:text-fg"
                }`}
                title={`Open ${f.sourceDoc} at the cited passage`}
              >
                <span className="font-serif italic">“{f.evidenceQuote}”</span>
                <span className="mt-0.5 block text-[10px] text-dim">
                  {f.sourceDoc?.split("/").pop()} · {f.extractor}
                </span>
              </button>
            ) : (
              <div className="mt-0.5 text-[11px] text-dim">
                asserted ({f.extractor})
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={depth === 0 ? "" : "mt-2"}>
      <div className="text-[12.5px] leading-snug text-fg">
        {goal} <span className="tabular-nums text-dim">[{conf}]</span>
      </div>
      <div className="mt-0.5 flex items-center gap-1.5">
        <span className="rounded-full border border-select/40 bg-select/10 px-2 py-px text-[10px] text-select">
          {node.rule?.name}
        </span>
        <span className="text-[10px] tabular-nums text-dim">
          rule conf {node.rule?.confidence.toFixed(2)}
        </span>
      </div>
      <div className="ml-[2px] mt-1 border-l border-line pl-3">
        {(node.children ?? []).map((child, i) => (
          <ProofTree
            key={i}
            node={child}
            depth={depth + 1}
            onOpenSource={onOpenSource}
            activeSource={activeSource}
          />
        ))}
      </div>
    </div>
  );
}
