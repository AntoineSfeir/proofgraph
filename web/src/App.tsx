import { useEffect, useMemo, useRef, useState } from "react";
import { fetchGraph } from "./api";
import { collectHighlight, type ProofHighlight } from "./proof";
import type { Answer, DocFocus, GraphPayload } from "./types";
import AskPanel from "./components/AskPanel";
import GraphView from "./components/GraphView";
import ProofTree from "./components/ProofTree";
import SourceViewer from "./components/SourceViewer";

function Logo() {
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden className="shrink-0">
      <line x1="5" y1="17" x2="11" y2="5" stroke="#334155" strokeWidth="1.5" />
      <line x1="11" y1="5" x2="17" y2="17" stroke="#334155" strokeWidth="1.5" />
      <line x1="5" y1="17" x2="17" y2="17" stroke="#10b981" strokeWidth="1.5" />
      <circle cx="11" cy="5" r="3" fill="#0ea5e9" />
      <circle cx="5" cy="17" r="3" fill="#10b981" />
      <circle cx="17" cy="17" r="3" fill="#10b981" />
    </svg>
  );
}

export default function App() {
  const [graph, setGraph] = useState<GraphPayload | null>(null);
  const [graphError, setGraphError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [selected, setSelected] = useState<Answer | null>(null);
  const [docFocus, setDocFocus] = useState<DocFocus | null>(null);

  const canvasRef = useRef<HTMLDivElement>(null);
  const [canvasSize, setCanvasSize] = useState({ w: 800, h: 600 });

  useEffect(() => {
    fetchGraph()
      .then(setGraph)
      .catch((e: unknown) =>
        setGraphError(e instanceof Error ? e.message : String(e)),
      );
  }, []);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      setCanvasSize({ w: el.clientWidth, h: el.clientHeight });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [docFocus]); // re-measure when the source pane opens/closes

  const highlight: ProofHighlight | null = useMemo(
    () => (selected ? collectHighlight(selected.proof) : null),
    [selected],
  );

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-3 border-b border-edge bg-panel/60 px-4 py-2.5 backdrop-blur">
        <Logo />
        <h1 className="text-[15px] font-semibold tracking-tight text-slate-100">
          ProofGraph
        </h1>
        <span className="hidden text-xs text-slate-500 sm:inline">
          facts trace to sources · rules trace to evidence
        </span>

        <div className="ml-auto flex items-center gap-2">
          {selected && (
            <div className="flex items-center gap-3 rounded-full border border-edge bg-surface px-3 py-1 text-[11px] text-slate-400">
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-proof" /> proof path
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-select" /> cited passage
              </span>
            </div>
          )}
          {graph && (
            <div className="rounded-full border border-edge bg-surface px-3 py-1 text-[11px] tabular-nums text-slate-400">
              {graph.nodes.length} entities · {graph.links.length} facts
            </div>
          )}
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Left: ask + answers + proof tree */}
        <aside className="flex w-[25rem] shrink-0 flex-col border-r border-edge bg-panel/40">
          <div className="min-h-0 flex-1">
            <AskPanel
              answers={answers}
              selected={selected}
              onAnswers={setAnswers}
              onSelect={(a) => {
                setSelected(a);
                setDocFocus(null);
              }}
            />
          </div>
          {selected && (
            <div className="fade-up max-h-[48%] overflow-y-auto border-t border-edge p-3">
              <div className="mb-2 flex items-center gap-2">
                <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                  Proof
                </span>
                <span className="h-px flex-1 bg-edge" />
                <span className="text-[10px] text-slate-500">
                  click a quote to open its source
                </span>
              </div>
              <ProofTree
                node={selected.proof}
                onOpenSource={setDocFocus}
                activeSource={docFocus}
              />
            </div>
          )}
        </aside>

        {/* Center: graph canvas */}
        <main ref={canvasRef} className="dot-grid relative min-w-0 flex-1">
          {graphError && (
            <div className="absolute inset-0 flex items-center justify-center p-8">
              <div className="max-w-sm rounded-lg border border-edge bg-panel p-5 text-center text-sm text-slate-400">
                Couldn’t reach the API ({graphError}). Start it with{" "}
                <code className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs text-slate-300">
                  npm run server
                </code>{" "}
                in the repo root.
              </div>
            </div>
          )}
          {graph && graph.nodes.length === 0 && (
            <div className="absolute inset-0 flex items-center justify-center p-8">
              <div className="max-w-sm rounded-lg border border-edge bg-panel p-5 text-center text-sm text-slate-400">
                The graph is empty. Seed it:{" "}
                <code className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs text-slate-300">
                  npx tsx src/cli.ts seed-demo
                </code>
              </div>
            </div>
          )}
          {graph && graph.nodes.length > 0 && (
            <GraphView
              graph={graph}
              highlight={highlight}
              width={canvasSize.w}
              height={canvasSize.h}
            />
          )}
        </main>

        {/* Right: source viewer, opens on citation click */}
        {docFocus && (
          <aside className="slide-in w-[34rem] shrink-0">
            <SourceViewer focus={docFocus} onClose={() => setDocFocus(null)} />
          </aside>
        )}
      </div>
    </div>
  );
}
