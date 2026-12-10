import { useEffect, useMemo, useRef, useState } from "react";
import { fetchGraph } from "./api";
import { collectHighlight, type ProofHighlight } from "./proof";
import type { Answer, DocFocus, GraphPayload } from "./types";
import AskPanel from "./components/AskPanel";
import GraphView from "./components/GraphView";
import ProofTree from "./components/ProofTree";
import RulesPanel from "./components/RulesPanel";
import SourceViewer from "./components/SourceViewer";

type RightPane = { kind: "source"; focus: DocFocus } | { kind: "rules" } | null;

export default function App() {
  const [graph, setGraph] = useState<GraphPayload | null>(null);
  const [graphError, setGraphError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [selected, setSelected] = useState<Answer | null>(null);
  const [rightPane, setRightPane] = useState<RightPane>(null);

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
  }, [rightPane]); // re-measure when a side pane opens/closes

  const highlight: ProofHighlight | null = useMemo(
    () => (selected ? collectHighlight(selected.proof) : null),
    [selected],
  );

  const docFocus = rightPane?.kind === "source" ? rightPane.focus : null;

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-10 items-center gap-3 border-b border-line bg-raised px-4">
        <div className="flex items-baseline gap-2">
          <span className="font-semibold text-proof">❯</span>
          <h1 className="text-[13px] font-semibold tracking-tight text-fg">
            proofgraph
          </h1>
          <span className="hidden text-[11px] text-dim lg:inline">
            facts trace to sources · rules trace to evidence
          </span>
        </div>

        <div className="ml-auto flex h-full items-center text-[11px]">
          {selected && (
            <div className="hidden h-full items-center gap-3 border-l border-line px-3 text-muted sm:flex">
              <span className="flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-proof" /> proof path
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-select" /> cited passage
              </span>
            </div>
          )}
          {graph && (
            <div className="flex h-full items-center border-l border-line px-3 tabular-nums text-muted">
              {graph.nodes.length} entities · {graph.links.length} facts
            </div>
          )}
          <button
            onClick={() =>
              setRightPane(rightPane?.kind === "rules" ? null : { kind: "rules" })
            }
            className={`flex h-full items-center border-l border-line px-3 transition-colors ${
              rightPane?.kind === "rules"
                ? "bg-surface text-fg"
                : "text-muted hover:bg-surface hover:text-fg"
            }`}
          >
            rulebook
          </button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Left: ask + answers + proof tree */}
        <aside className="flex w-[25rem] shrink-0 flex-col border-r border-line bg-surface">
          <div className="min-h-0 flex-1">
            <AskPanel
              answers={answers}
              selected={selected}
              onAnswers={setAnswers}
              onSelect={(a) => {
                setSelected(a);
                setRightPane((p) => (p?.kind === "source" ? null : p));
              }}
            />
          </div>
          {selected && (
            <div className="fade-up max-h-[48%] overflow-y-auto border-t border-line p-3">
              <div className="mb-2 flex items-center gap-2">
                <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-dim">
                  proof
                </span>
                <span className="h-px flex-1 bg-line" />
                <span className="text-[10px] text-dim">
                  click a quote to open its source
                </span>
              </div>
              <ProofTree
                node={selected.proof}
                onOpenSource={(focus) => setRightPane({ kind: "source", focus })}
                activeSource={docFocus}
              />
            </div>
          )}
        </aside>

        {/* Center: graph canvas */}
        <main ref={canvasRef} className="dot-grid relative min-w-0 flex-1 bg-bg">
          {graphError && (
            <div className="absolute inset-0 flex items-center justify-center p-8">
              <div className="max-w-sm border border-line bg-surface p-5 text-center text-xs leading-relaxed text-muted">
                couldn’t reach the api ({graphError})
                <br />
                <span className="text-dim">start it with</span>{" "}
                <span className="text-fg">npm run server</span>{" "}
                <span className="text-dim">in the repo root</span>
              </div>
            </div>
          )}
          {graph && graph.nodes.length === 0 && (
            <div className="absolute inset-0 flex items-center justify-center p-8">
              <div className="max-w-sm border border-line bg-surface p-5 text-center text-xs leading-relaxed text-muted">
                the graph is empty
                <br />
                <span className="text-dim">seed it:</span>{" "}
                <span className="text-fg">npx tsx src/cli.ts seed-demo</span>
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

        {/* Right: source viewer or rulebook */}
        {rightPane?.kind === "source" && (
          <aside className="slide-in w-[34rem] shrink-0">
            <SourceViewer focus={rightPane.focus} onClose={() => setRightPane(null)} />
          </aside>
        )}
        {rightPane?.kind === "rules" && (
          <aside className="slide-in w-[30rem] shrink-0">
            <RulesPanel onClose={() => setRightPane(null)} />
          </aside>
        )}
      </div>
    </div>
  );
}
