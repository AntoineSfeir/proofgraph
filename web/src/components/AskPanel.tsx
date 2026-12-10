import { useEffect, useRef, useState } from "react";
import { ask, fetchVocab, type Vocab } from "../api";
import type { Answer, MissingPremises } from "../types";

interface Props {
  onAnswers: (answers: Answer[]) => void;
  onSelect: (answer: Answer | null) => void;
  answers: Answer[];
  selected: Answer | null;
}

const ANY = "__any__";

interface Example {
  question: string;
  goal: string;
  note?: string;
}

const EXAMPLES: Example[] = [
  {
    question: "Where is Velvet Antenna based?",
    goal: "velvet_antenna based_in ?city",
    note: "needs 3 chained facts",
  },
  {
    question: "Which cities has Ramona Quave performed in?",
    goal: "ramona_quave performed_in ?city",
    note: "she never performed directly — her band did",
  },
  {
    question: "Who is signed to Meridian Audio Group?",
    goal: "?artist signed_to meridian_audio_group",
    note: "follows an acquisition",
  },
  {
    question: "Where has Hollow Palms performed?",
    goal: "hollow_palms performed_in ?city",
    note: "proved through a concert event",
  },
  {
    question: "Where is Ramona Quave based?",
    goal: "ramona_quave based_in ?city",
    note: "unprovable — watch it name the missing evidence",
  },
  {
    question: "Who manages Velvet Antenna?",
    goal: "?who manages velvet_antenna",
    note: "nothing supports an answer, so it says so",
  },
];

function toTerm(value: string, variable: string): string {
  return value === ANY ? variable : value.replaceAll(" ", "_");
}

function pretty(term: string): string {
  return term.replaceAll("_", " ");
}

export default function AskPanel({ onAnswers, onSelect, answers, selected }: Props) {
  const [vocab, setVocab] = useState<Vocab | null>(null);
  const [mode, setMode] = useState<"guided" | "expert">("guided");
  const [examplesOpen, setExamplesOpen] = useState(true);

  // Guided state
  const [subj, setSubj] = useState<string>(ANY);
  const [rel, setRel] = useState<string>("");
  const [obj, setObj] = useState<string>(ANY);

  // Expert state
  const [goal, setGoal] = useState(EXAMPLES[0]?.goal ?? "");

  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState(false);
  const [lastQuestion, setLastQuestion] = useState<string | null>(null);
  const [missing, setMissing] = useState<MissingPremises[]>([]);
  const [error, setError] = useState<string | null>(null);
  /** Optional as-of date: restrict proofs to facts valid on this day. */
  const [at, setAt] = useState<string>("");
  const [showAt, setShowAt] = useState(false);

  const expertInputRef = useRef<HTMLInputElement>(null);
  const subjSelectRef = useRef<HTMLSelectElement>(null);

  // "/" anywhere focuses the question box.
  useEffect(() => {
    function focusAsk() {
      (expertInputRef.current ?? subjSelectRef.current)?.focus();
    }
    window.addEventListener("modus:focus-ask", focusAsk);
    return () => window.removeEventListener("modus:focus-ask", focusAsk);
  }, []);

  useEffect(() => {
    fetchVocab()
      .then((v) => {
        setVocab(v);
        if (v.entities[0]) setSubj(v.entities.includes("velvet antenna") ? "velvet antenna" : v.entities[0]);
        if (v.relations[0]) setRel(v.relations.includes("based_in") ? "based_in" : v.relations[0]);
      })
      .catch(() => setVocab({ entities: [], relations: [], docs: [] }));
  }, []);

  async function run(g: string, label?: string) {
    setBusy(true);
    setError(null);
    onSelect(null);
    try {
      const res = await ask(g.trim(), at || null);
      onAnswers(res.answers);
      setMissing(res.missing);
      setAsked(true);
      setExamplesOpen(false); // make room for the answers
      setLastQuestion(label ?? null);
      if (res.answers.length > 0) onSelect(res.answers[0] ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      onAnswers([]);
      setMissing([]);
      setAsked(true);
    } finally {
      setBusy(false);
    }
  }

  function runGuided() {
    if (!rel) return;
    if (subj === ANY && obj === ANY) {
      setError("pick at least one specific entity");
      return;
    }
    const g = `${toTerm(subj, "?who")} ${rel} ${toTerm(obj, "?what")}`;
    setGoal(g);
    void run(g);
  }

  const selectCls =
    "min-w-0 flex-1 appearance-none rounded-lg border border-line bg-bg px-2.5 py-1.5 text-[12px] text-fg outline-none transition-colors focus:border-focus";

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-hair p-3">
        <div className="mb-1.5 flex items-baseline justify-between">
          <label className="text-[10px] font-semibold uppercase tracking-[0.16em] text-dim">
            ask a question
          </label>
          <span className="flex items-baseline gap-2.5">
            <button
              onClick={() => {
                if (showAt) setAt("");
                setShowAt(!showAt);
              }}
              className={`text-[10px] transition-colors hover:text-fg ${
                at ? "text-focus" : "text-dim"
              }`}
              title="Ask what was provable on a given date"
            >
              {at ? `as of ${at} ✕` : "as of…"}
            </button>
            <button
              onClick={() => setMode(mode === "guided" ? "expert" : "guided")}
              className="text-[10px] text-dim transition-colors hover:text-fg"
            >
              {mode === "guided" ? "expert mode" : "guided mode"}
            </button>
          </span>
        </div>

        {showAt && (
          <div className="fade-up mb-2 flex items-center gap-2">
            <input
              type="date"
              value={at}
              onChange={(e) => setAt(e.target.value)}
              className="rounded-lg border border-line bg-bg px-2.5 py-1 text-[12px] text-fg outline-none transition-colors focus:border-focus"
              aria-label="As-of date"
            />
            <span className="font-sans text-[10.5px] leading-tight text-dim">
              only facts valid on this day can enter a proof
            </span>
          </div>
        )}

        {mode === "guided" ? (
          <div className="space-y-1.5">
            <div className="flex gap-1.5">
              <select
                ref={subjSelectRef}
                value={subj}
                onChange={(e) => setSubj(e.target.value)}
                className={selectCls}
              >
                <option value={ANY}>anyone / anything</option>
                {vocab?.entities.map((en) => (
                  <option key={en} value={en}>
                    {en}
                  </option>
                ))}
              </select>
              <select
                value={rel}
                onChange={(e) => setRel(e.target.value)}
                className={`${selectCls} text-select`}
              >
                {vocab?.relations.map((r) => (
                  <option key={r} value={r}>
                    {pretty(r)}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex gap-1.5">
              <select value={obj} onChange={(e) => setObj(e.target.value)} className={selectCls}>
                <option value={ANY}>anyone / anything</option>
                {vocab?.entities.map((en) => (
                  <option key={en} value={en}>
                    {en}
                  </option>
                ))}
              </select>
              <button
                onClick={runGuided}
                disabled={busy || !rel}
                className="shrink-0 rounded-lg border border-proof/50 bg-proof/10 px-4 text-[12px] font-medium text-proof transition-colors hover:bg-proof/20 disabled:opacity-50"
              >
                {busy ? "proving…" : "prove it"}
              </button>
            </div>
            <div className="font-sans text-[10.5px] text-dim">
              “anyone / anything” asks the graph to fill in the blank
            </div>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void run(goal);
            }}
            className="flex items-stretch overflow-hidden rounded-lg border border-line bg-bg transition-colors focus-within:border-focus"
          >
            <span className="flex items-center pl-2.5 pr-1 text-proof">❯</span>
            <input
              ref={expertInputRef}
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              spellCheck={false}
              autoComplete="off"
              className="min-w-0 flex-1 bg-transparent py-1.5 pr-2 text-[13px] text-fg placeholder-dim outline-none"
              placeholder="subject relation object · ?terms are variables"
            />
            <button
              type="submit"
              disabled={busy}
              className="border-l border-line px-3 text-[12px] font-medium text-muted transition-colors hover:bg-raised hover:text-fg disabled:opacity-50"
            >
              {busy ? "proving…" : "prove"}
            </button>
          </form>
        )}

        {error && (
          <div className="mt-2 rounded-lg border border-danger/40 bg-danger/10 px-2.5 py-1 font-sans text-[11px] text-danger">
            {error}
          </div>
        )}
      </div>

      {/* Example questions (collapse after the first ask to give answers room) */}
      <div className="border-b border-hair px-3 py-2.5">
        <button
          onClick={() => setExamplesOpen((o) => !o)}
          className="flex w-full items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-dim transition-colors hover:text-muted"
          aria-expanded={examplesOpen}
        >
          <span
            className={`inline-block transition-transform ${examplesOpen ? "rotate-90" : ""}`}
          >
            ▸
          </span>
          try one
          {!examplesOpen && (
            <span className="font-sans font-normal normal-case tracking-normal">
              · {EXAMPLES.length} example questions
            </span>
          )}
        </button>
        {examplesOpen && (
          <div className="mt-1.5 space-y-1">
            {EXAMPLES.map((ex) => (
              <button
                key={ex.goal}
                onClick={() => {
                  setGoal(ex.goal);
                  void run(ex.goal, ex.question);
                }}
                className="block w-full rounded-lg border border-transparent px-2 py-1 text-left transition-colors hover:border-hair hover:bg-raised/60"
              >
                <span className="font-sans text-[12px] text-muted">{ex.question}</span>
                {ex.note && (
                  <span className="ml-1.5 font-sans text-[10.5px] text-dim">— {ex.note}</span>
                )}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="min-h-[108px] flex-1 overflow-y-auto p-3">
        {!asked && !busy && (
          <div className="mt-4 px-2 text-center font-sans text-[12px] leading-relaxed text-dim">
            answers appear here — every one with a complete,
            <br />
            clickable chain of evidence behind it
          </div>
        )}
        {asked && lastQuestion && answers.length > 0 && (
          <div className="mb-2 text-[11px] text-dim">
            {lastQuestion}
            {at && <span className="ml-1.5 text-focus">as of {at}</span>}
          </div>
        )}
        {asked && answers.length === 0 && !busy && (
          <div className="fade-up mt-4 px-2 font-sans text-[12px] leading-relaxed">
            <div className="text-center text-dim">
              <span className="text-muted">no proof found{at ? ` as of ${at}` : ""}</span>
              <br />
              nothing in the sources supports an answer,
              <br />
              so modus says so instead of guessing
            </div>
            {missing.length > 0 && (
              <div className="mt-4 rounded-xl border border-focus/30 bg-focus/5 p-3">
                <div className="mb-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-focus">
                  what would close the gap
                </div>
                {missing.map((m, i) => (
                  <div key={i} className="mb-1 text-[11.5px] text-muted">
                    if established:{" "}
                    {m.assume.map((a, j) => (
                      <span key={j} className="font-mono text-fg">
                        {j > 0 && <span className="font-sans text-dim"> and </span>}
                        {a.subject} {a.relation.replaceAll("_", " ")} {a.object}
                      </span>
                    ))}
                    <span className="text-dim"> — a proof would complete</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        {answers.map((a, i) => {
          const parts = Object.entries(a.bindings).map(([, val]) => val);
          const label =
            parts.length > 0
              ? parts.join(", ")
              : `${pretty(a.proof.goal.subject)} ${pretty(a.proof.goal.relation)} ${pretty(a.proof.goal.object)}`;
          const isSel = a === selected;
          const conf = a.confidence;
          return (
            <button
              key={i}
              onClick={() => onSelect(a)}
              className={`fade-up mb-2 block w-full rounded-xl border px-3 py-2.5 text-left transition-all ${
                isSel
                  ? "border-select/70 bg-select/5"
                  : "border-line bg-bg/60 hover:border-dim hover:shadow-lift"
              }`}
              style={isSel ? { borderLeftWidth: 3 } : undefined}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span
                  className={`truncate text-[13px] font-medium ${
                    isSel ? "text-fg" : "text-muted"
                  }`}
                >
                  {label}
                </span>
                <span className="flex shrink-0 items-baseline gap-1.5">
                  {a.proofCount > 1 && (
                    <span
                      className="rounded-full border border-proof/40 bg-proof/10 px-1.5 py-px text-[9.5px] text-proof"
                      title="independently corroborated: multiple distinct proof chains reach this answer"
                    >
                      ×{a.proofCount} proofs
                    </span>
                  )}
                  {(a.interval.from || a.interval.to) && (
                    <span
                      className="text-[10px] text-dim"
                      title="when this answer holds"
                    >
                      {a.interval.from ?? "…"}→{a.interval.to ?? ""}
                    </span>
                  )}
                  <span
                    className="text-[11px] tabular-nums text-dim"
                    title="confidence: how directly the evidence supports this chain; independent proofs raise it"
                  >
                    {Math.round(conf * 100)}% sure
                  </span>
                </span>
              </div>
              <div className="mt-2 h-1 overflow-hidden rounded-full bg-line">
                <div
                  className="meter-fill h-full rounded-full transition-[width]"
                  style={{ width: `${Math.round(conf * 100)}%` }}
                />
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
