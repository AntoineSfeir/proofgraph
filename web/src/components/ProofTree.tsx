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
          <span className="mt-[5px] h-2 w-2 shrink-0 rounded-full bg-proof shadow-[0_0_6px_rgba(16,185,129,0.6)]" />
          <div className="min-w-0 flex-1">
            <div className="font-mono text-[12.5px] leading-snug text-slate-200">
              {goal}{" "}
              <span className="tabular-nums text-slate-500">[{conf}]</span>
            </div>
            {hasSource ? (
              <button
                onClick={() =>
                  onOpenSource({ path: f.sourceDoc!, start: f.spanStart!, end: f.spanEnd! })
                }
                className={`mt-1 block w-full rounded-md border-l-2 px-2 py-1 text-left text-[12px] leading-snug transition-colors ${
                  isActive
                    ? "border-select bg-amber-950/40 text-amber-100"
                    : "border-slate-600 bg-slate-800/70 text-slate-400 hover:border-select/70 hover:bg-slate-800 hover:text-slate-200"
                }`}
                title={`Open ${f.sourceDoc} at the cited passage`}
              >
                <span className="font-serif italic">“{f.evidenceQuote}”</span>
                <span className="mt-0.5 block font-mono text-[10px] text-slate-500">
                  {f.sourceDoc?.split("/").pop()} · {f.extractor}
                </span>
              </button>
            ) : (
              <div className="mt-0.5 text-[11px] text-slate-500">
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
      <div className="font-mono text-[12.5px] leading-snug text-slate-200">
        {goal} <span className="tabular-nums text-slate-500">[{conf}]</span>
      </div>
      <div className="mt-0.5 flex items-center gap-1.5">
        <span className="rounded-full border border-select/40 bg-amber-950/30 px-1.5 py-px font-mono text-[10px] text-amber-200/90">
          {node.rule?.name}
        </span>
        <span className="text-[10px] tabular-nums text-slate-500">
          rule conf {node.rule?.confidence.toFixed(2)}
        </span>
      </div>
      <div className="ml-[3px] mt-1 border-l border-slate-700/60 pl-3">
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
