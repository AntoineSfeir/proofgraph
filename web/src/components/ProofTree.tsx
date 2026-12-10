import type { DocFocus, ProofNode } from "../types";

interface Props {
  node: ProofNode;
  depth?: number;
  onOpenSource: (focus: DocFocus) => void;
  activeSource: DocFocus | null;
}

/**
 * Recursive proof-tree inspector. Rule applications nest; fact leaves carry
 * their evidence quote and a button that opens the source at the exact span.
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
      <div className="mt-1.5" style={{ marginLeft: depth * 16 }}>
        <div className="flex items-start gap-2">
          <span className="text-proof mt-0.5 shrink-0">●</span>
          <div className="min-w-0">
            <div className="text-sm text-slate-200">
              {goal} <span className="text-slate-500">[{conf}]</span>
            </div>
            {hasSource ? (
              <button
                onClick={() =>
                  onOpenSource({ path: f.sourceDoc!, start: f.spanStart!, end: f.spanEnd! })
                }
                className={`mt-0.5 block max-w-full truncate rounded px-1.5 py-0.5 text-left text-xs italic transition-colors ${
                  isActive
                    ? "bg-amber-900/40 text-amber-200"
                    : "bg-slate-800 text-slate-400 hover:bg-slate-700 hover:text-slate-200"
                }`}
                title={`Open ${f.sourceDoc} at the cited passage`}
              >
                “{f.evidenceQuote}” — {f.sourceDoc?.split("/").pop()}
              </button>
            ) : (
              <div className="mt-0.5 text-xs text-slate-500">
                asserted ({f.extractor})
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mt-1.5" style={{ marginLeft: depth * 16 }}>
      <div className="text-sm text-slate-200">
        <span className="text-select">▸</span> {goal}{" "}
        <span className="text-slate-500">[{conf}]</span>
      </div>
      <div className="text-xs text-slate-500">
        by rule <span className="font-mono text-slate-400">{node.rule?.name}</span>{" "}
        ({node.rule?.confidence.toFixed(2)})
      </div>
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
  );
}
