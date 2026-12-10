import { useEffect, useMemo, useRef, useState } from "react";
import { fetchGraph, fetchVocab } from "./api";
import { collectHighlight, type ProofHighlight } from "./proof";
import type { Answer, DocFocus, GraphPayload } from "./types";
import AskPanel from "./components/AskPanel";
import GraphView from "./components/GraphView";
import ProofTree from "./components/ProofTree";
import RulesPanel from "./components/RulesPanel";
import SourceViewer from "./components/SourceViewer";

type RightPane = { kind: "source"; focus: DocFocus } | { kind: "rules" } | null;

const WELCOMED_KEY = "proofgraph-welcomed";

function Welcome({
  docs,
  onBrowse,
  onDismiss,
}: {
  docs: string[];
  onBrowse: (path: string) => void;
  onDismiss: () => void;
}) {
  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center bg-bg/70 p-8 backdrop-blur-[2px]">
      <div className="fade-up max-w-md border border-line bg-surface shadow-2xl">
        <div className="border-b border-line px-5 py-3">
          <span className="text-[13px] font-semibold text-fg">
            every answer comes with receipts
          </span>
        </div>
        <div className="space-y-3 px-5 py-4 text-[12px] leading-relaxed text-muted">
          <p>
            proofgraph reads documents, keeps only facts it can point back to,
            and answers questions by chaining those facts together —{" "}
            <span className="text-fg">never by guessing</span>.
          </p>
          <ol className="space-y-2">
            <li>
              <span className="text-proof">1.</span> ask — pick a question on
              the left, or build your own
            </li>
            <li>
              <span className="text-proof">2.</span> watch the green trail — the
              facts the answer travels through light up in the graph
            </li>
            <li>
              <span className="text-proof">3.</span> check the evidence — click
              any quoted line to see the original sentence, highlighted
            </li>
          </ol>
          <p className="text-dim">
            this demo was read from two short fictional music-press articles:
          </p>
          <div className="flex flex-wrap gap-1.5">
            {docs.map((d) => (
              <button
                key={d}
                onClick={() => onBrowse(d)}
                className="border border-line px-2 py-0.5 text-[11px] text-muted transition-colors hover:border-dim hover:text-fg"
              >
                {d.split("/").pop()}
              </button>
            ))}
          </div>
        </div>
        <div className="border-t border-line px-5 py-3 text-right">
          <button
            onClick={onDismiss}
            className="border border-proof/50 bg-proof/10 px-4 py-1.5 text-[12px] font-medium text-proof transition-colors hover:bg-proof/20"
          >
            got it — let me try
          </button>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [graph, setGraph] = useState<GraphPayload | null>(null);
  const [graphError, setGraphError] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [selected, setSelected] = useState<Answer | null>(null);
  const [rightPane, setRightPane] = useState<RightPane>(null);
  const [docs, setDocs] = useState<string[]>([]);
  const [welcomed, setWelcomed] = useState<boolean>(
    () => localStorage.getItem(WELCOMED_KEY) === "1",
  );

  const canvasRef = useRef<HTMLDivElement>(null);
  const [canvasSize, setCanvasSize] = useState({ w: 800, h: 600 });

  useEffect(() => {
    fetchGraph()
      .then(setGraph)
      .catch((e: unknown) =>
        setGraphError(e instanceof Error ? e.message : String(e)),
      );
    fetchVocab()
      .then((v) => setDocs(v.docs))
      .catch(() => setDocs([]));
  }, []);

  function dismissWelcome() {
    localStorage.setItem(WELCOMED_KEY, "1");
    setWelcomed(true);
  }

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
            onClick={() => setWelcomed(false)}
            className="flex h-full items-center border-l border-line px-3 text-muted transition-colors hover:bg-surface hover:text-fg"
            title="What is this?"
          >
            help
          </button>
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
          {graph && graph.nodes.length > 0 && (
            <div className="pointer-events-none absolute bottom-3 left-4 text-[10.5px] text-dim">
              drag nodes · hover an edge for its fact · pick an answer to light
              its proof
            </div>
          )}
          {!welcomed && graph && graph.nodes.length > 0 && (
            <Welcome
              docs={docs}
              onBrowse={(path) => {
                dismissWelcome();
                setRightPane({ kind: "source", focus: { path, start: 0, end: 0 } });
              }}
              onDismiss={dismissWelcome}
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
