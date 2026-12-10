import { useEffect, useMemo, useRef, useState } from "react";
import { fetchCheck, fetchGraph, fetchVocab } from "./api";
import { collectHighlight, type ProofHighlight } from "./proof";
import { applyTheme, storedTheme, THEMES } from "./theme";
import type { Answer, DocFocus, GraphPayload } from "./types";
import AskPanel from "./components/AskPanel";
import CheckPanel from "./components/CheckPanel";
import EntityPanel from "./components/EntityPanel";
import GraphView from "./components/GraphView";
import ProofTree from "./components/ProofTree";
import RulesPanel from "./components/RulesPanel";
import SourceViewer from "./components/SourceViewer";

type RightPane =
  | { kind: "source"; focus: DocFocus }
  | { kind: "rules" }
  | { kind: "entity"; id: string }
  | { kind: "check" }
  | null;

const WELCOMED_KEY = "modus-welcomed";

function ThemePicker({
  theme,
  onPick,
  onClose,
}: {
  theme: string;
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  return (
    <>
      <div className="fixed inset-0 z-20" onClick={onClose} />
      <div className="fade-up absolute right-2 top-11 z-30 w-48 overflow-hidden rounded-xl border border-hair bg-surface py-1 shadow-float">
        {THEMES.map((t) => (
          <button
            key={t.id}
            onClick={() => {
              onPick(t.id);
              onClose();
            }}
            className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-[12px] transition-colors hover:bg-raised ${
              theme === t.id ? "text-fg" : "text-muted"
            }`}
          >
            <span
              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-hair"
              style={{ background: t.surface }}
            >
              {theme === t.id && <span className="text-[9px] text-proof">●</span>}
            </span>
            <span className="flex-1">{t.label}</span>
            <span className="flex gap-1">
              {t.accents.map((a) => (
                <span key={a} className="h-1.5 w-1.5 rounded-full" style={{ background: a }} />
              ))}
            </span>
          </button>
        ))}
      </div>
    </>
  );
}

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
      <div className="fade-up max-w-md overflow-hidden rounded-2xl border border-hair bg-surface shadow-float">
        <div className="px-6 pt-5">
          <span className="text-[13.5px] font-semibold text-fg">
            every answer comes with receipts
          </span>
        </div>
        <div className="mx-6 mt-3 border-t border-hair" />
        <div className="space-y-3 px-6 py-4 font-sans text-[12.5px] leading-relaxed text-muted">
          <p>
            modus reads documents, keeps only facts it can point back to, and
            answers questions by chaining those facts together —{" "}
            <span className="text-fg">never by guessing</span>.
          </p>
          <ol className="space-y-2">
            <li>
              <span className="font-mono text-proof">1.</span> ask — pick a
              question on the left, or build your own
            </li>
            <li>
              <span className="font-mono text-proof">2.</span> watch the green
              trail — the facts the answer travels through light up in the graph
            </li>
            <li>
              <span className="font-mono text-proof">3.</span> check the
              evidence — click any quoted line to see the original sentence,
              highlighted
            </li>
          </ol>
          <p className="text-dim">
            this demo was read from fictional music-press articles:
          </p>
          <div className="flex flex-wrap gap-1.5">
            {docs.map((d) => (
              <button
                key={d}
                onClick={() => onBrowse(d)}
                className="rounded-full border border-line px-2.5 py-0.5 font-mono text-[11px] text-muted transition-colors hover:border-dim hover:text-fg"
              >
                {d.split("/").pop()}
              </button>
            ))}
          </div>
        </div>
        <div className="border-t border-hair bg-raised/40 px-6 py-3.5 text-right">
          <button
            onClick={onDismiss}
            className="rounded-lg border border-proof/50 bg-proof/10 px-4 py-1.5 text-[12px] font-medium text-proof transition-colors hover:bg-proof/20"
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
  const [theme, setTheme] = useState<string>(() => storedTheme());
  const [themeOpen, setThemeOpen] = useState(false);
  const [issues, setIssues] = useState<number | null>(null);

  useEffect(() => {
    fetchCheck()
      .then((d) => setIssues(d.contradictions.length))
      .catch(() => setIssues(null));
  }, []);

  function pickTheme(id: string) {
    applyTheme(id);
    setTheme(id);
  }

  // Keyboard: "/" focuses the ask box, "?" opens help, Esc closes layers.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement | null;
      const typing =
        el instanceof HTMLInputElement ||
        el instanceof HTMLTextAreaElement ||
        el instanceof HTMLSelectElement;
      if (e.key === "Escape") {
        setThemeOpen(false);
        setRightPane(null);
        return;
      }
      if (typing) return;
      if (e.key === "/") {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent("modus:focus-ask"));
      } else if (e.key === "?") {
        setWelcomed(false);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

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
      <header className="relative flex h-10 items-center gap-3 border-b border-hair bg-raised px-4">
        <div className="flex items-baseline gap-2">
          <span className="font-semibold text-proof">❯</span>
          <h1 className="text-[13px] font-semibold tracking-tight text-fg">
            modus
          </h1>
          <span className="hidden font-sans text-[11px] text-dim lg:inline">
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
          {issues !== null && (
            <button
              onClick={() =>
                setRightPane(rightPane?.kind === "check" ? null : { kind: "check" })
              }
              className={`flex h-full items-center gap-1.5 border-l border-line px-3 transition-colors hover:bg-surface ${
                issues > 0 ? "text-danger" : "text-muted hover:text-fg"
              }`}
              title="Consistency: functional constraints swept against everything the graph can derive"
            >
              <span className={issues > 0 ? "text-danger" : "text-proof"}>
                {issues > 0 ? "✕" : "✓"}
              </span>
              {issues > 0 ? `${issues} contradiction${issues === 1 ? "" : "s"}` : "consistent"}
            </button>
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
          <button
            onClick={() => setThemeOpen((o) => !o)}
            className={`flex h-full items-center gap-1.5 border-l border-line px-3 transition-colors ${
              themeOpen ? "bg-surface text-fg" : "text-muted hover:bg-surface hover:text-fg"
            }`}
            title="Choose a theme"
          >
            <span className="h-2 w-2 rounded-full border border-hair bg-bg" />
            theme
          </button>
        </div>
        {themeOpen && (
          <ThemePicker theme={theme} onPick={pickTheme} onClose={() => setThemeOpen(false)} />
        )}
      </header>

      <div className="flex min-h-0 flex-1 gap-2 p-2">
        {/* Left: ask + answers + proof tree */}
        <aside className="flex w-[25rem] shrink-0 flex-col overflow-hidden rounded-xl border border-hair bg-surface">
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
            <div className="fade-up max-h-[44%] overflow-y-auto border-t border-hair p-3">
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
        <main
          ref={canvasRef}
          className="dot-grid relative min-w-0 flex-1 overflow-hidden rounded-xl border border-hair bg-bg"
        >
          {graphError && (
            <div className="absolute inset-0 flex items-center justify-center p-8">
              <div className="max-w-sm rounded-xl border border-hair bg-surface p-5 text-center font-sans text-xs leading-relaxed text-muted shadow-lift">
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
              <div className="max-w-sm rounded-xl border border-hair bg-surface p-5 text-center font-sans text-xs leading-relaxed text-muted shadow-lift">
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
              theme={theme}
              onNodeClick={(id) => setRightPane({ kind: "entity", id })}
              onLinkClick={(link) =>
                link.sourceDoc !== null && link.spanStart !== null && link.spanEnd !== null
                  ? setRightPane({
                      kind: "source",
                      focus: {
                        path: link.sourceDoc,
                        start: link.spanStart,
                        end: link.spanEnd,
                      },
                    })
                  : setRightPane({ kind: "entity", id: link.source })
              }
            />
          )}
          {graph && graph.nodes.length > 0 && (
            <div className="pointer-events-none absolute bottom-3 left-4 font-sans text-[11px] text-dim">
              click an entity for its facts · click an edge for its source ·
              pick an answer to light its proof ·{" "}
              <span className="font-mono">/</span> to ask ·{" "}
              <span className="font-mono">esc</span> closes panes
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
          <aside className="slide-in w-[34rem] shrink-0 overflow-hidden rounded-xl border border-hair shadow-float">
            <SourceViewer focus={rightPane.focus} onClose={() => setRightPane(null)} />
          </aside>
        )}
        {rightPane?.kind === "rules" && (
          <aside className="slide-in w-[30rem] shrink-0 overflow-hidden rounded-xl border border-hair shadow-float">
            <RulesPanel onClose={() => setRightPane(null)} />
          </aside>
        )}
        {rightPane?.kind === "entity" && graph && (
          <aside className="slide-in w-[28rem] shrink-0 overflow-hidden rounded-xl border border-hair shadow-float">
            <EntityPanel
              entity={rightPane.id}
              graph={graph}
              onOpenSource={(focus) => setRightPane({ kind: "source", focus })}
              onNavigate={(id) => setRightPane({ kind: "entity", id })}
              onClose={() => setRightPane(null)}
            />
          </aside>
        )}
        {rightPane?.kind === "check" && (
          <aside className="slide-in w-[32rem] shrink-0 overflow-hidden rounded-xl border border-hair shadow-float">
            <CheckPanel
              onOpenSource={(focus) => setRightPane({ kind: "source", focus })}
              onClose={() => setRightPane(null)}
            />
          </aside>
        )}
      </div>
    </div>
  );
}
