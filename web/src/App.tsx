import { useEffect, useMemo, useRef, useState } from "react";
import { fetchGraph } from "./api";
import { collectHighlight, type ProofHighlight } from "./proof";
import type { Answer, DocFocus, GraphPayload } from "./types";
import AskPanel from "./components/AskPanel";
import GraphView from "./components/GraphView";
import ProofTree from "./components/ProofTree";
import SourceViewer from "./components/SourceViewer";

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
      <header className="flex items-baseline gap-3 border-b border-slate-800 px-4 py-2.5">
        <h1 className="text-sm font-semibold tracking-wide text-slate-100">
          ProofGraph
        </h1>
        <span className="text-xs text-slate-500">
          facts trace to sources · rules trace to evidence
        </span>
        {graph && (
          <span className="ml-auto text-xs text-slate-500">
            {graph.nodes.length} entities · {graph.links.length} facts
          </span>
        )}
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Left: ask + answers + proof tree */}
        <aside className="flex w-96 shrink-0 flex-col border-r border-slate-800">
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
            <div className="max-h-[45%] overflow-y-auto border-t border-slate-800 p-3">
              <div className="mb-1 text-xs uppercase tracking-wide text-slate-500">
                Proof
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
        <main ref={canvasRef} className="relative min-w-0 flex-1">
          {graphError && (
            <div className="absolute inset-0 flex items-center justify-center p-8 text-center text-sm text-slate-400">
              Couldn’t reach the API ({graphError}). Start it with{" "}
              <code className="mx-1 rounded bg-slate-800 px-1">npm run server</code>{" "}
              in the repo root.
            </div>
          )}
          {graph && graph.nodes.length === 0 && (
            <div className="absolute inset-0 flex items-center justify-center p-8 text-center text-sm text-slate-400">
              The graph is empty. Seed it:{" "}
              <code className="mx-1 rounded bg-slate-800 px-1">
                npx tsx src/cli.ts seed-demo
              </code>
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
          <aside className="w-[32rem] shrink-0">
            <SourceViewer focus={docFocus} onClose={() => setDocFocus(null)} />
          </aside>
        )}
      </div>
    </div>
  );
}
