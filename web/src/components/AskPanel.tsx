import { useState } from "react";
import { ask } from "../api";
import type { Answer } from "../types";

interface Props {
  onAnswers: (answers: Answer[]) => void;
  onSelect: (answer: Answer | null) => void;
  answers: Answer[];
  selected: Answer | null;
}

const EXAMPLES = [
  "velvet_antenna based_in ?city",
  "ramona_quave performed_in ?city",
  "?artist signed_to meridian_audio_group",
  "velvet_antenna signed_to ?label",
];

export default function AskPanel({ onAnswers, onSelect, answers, selected }: Props) {
  const [goal, setGoal] = useState(EXAMPLES[0] ?? "");
  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(g: string) {
    setBusy(true);
    setError(null);
    onSelect(null);
    try {
      // Underscores in entity names are handled server-side.
      const res = await ask(g.trim());
      onAnswers(res.answers);
      setAsked(true);
      if (res.answers.length > 0) onSelect(res.answers[0] ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      onAnswers([]);
      setAsked(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-line p-3">
        <label className="mb-1.5 flex items-baseline justify-between text-[10px] font-semibold uppercase tracking-[0.16em] text-dim">
          prove a goal
          <span className="font-normal normal-case tracking-normal">
            ?terms are variables
          </span>
        </label>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(goal);
          }}
          className="flex items-stretch border border-line bg-bg transition-colors focus-within:border-focus"
        >
          <span className="flex items-center pl-2.5 pr-1 text-proof">❯</span>
          <input
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            spellCheck={false}
            autoComplete="off"
            className="min-w-0 flex-1 bg-transparent py-1.5 pr-2 text-[13px] text-fg placeholder-dim outline-none"
            placeholder="subject relation object"
          />
          <button
            type="submit"
            disabled={busy}
            className="border-l border-line px-3 text-[12px] font-medium text-muted transition-colors hover:bg-raised hover:text-fg disabled:opacity-50"
          >
            {busy ? "proving…" : "prove"}
          </button>
        </form>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {EXAMPLES.map((ex) => (
            <button
              key={ex}
              onClick={() => {
                setGoal(ex);
                void run(ex);
              }}
              className="border border-line/80 bg-surface px-1.5 py-0.5 text-[10.5px] text-muted transition-colors hover:border-dim hover:text-fg"
            >
              {ex}
            </button>
          ))}
        </div>
        {error && (
          <div className="mt-2 border border-red-900/60 bg-red-950/30 px-2 py-1 text-[11px] text-red-300">
            {error}
          </div>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {!asked && !busy && (
          <div className="mt-6 px-2 text-center text-[12px] leading-relaxed text-dim">
            ask for something the graph must <span className="text-muted">prove</span>, not guess
            <br />
            try a chip above — the first one needs three hops
          </div>
        )}
        {asked && answers.length === 0 && !busy && (
          <div className="mt-6 px-2 text-center text-[12px] leading-relaxed text-dim">
            no proof found
            <br />
            proofgraph answers only what it can prove from sourced facts
          </div>
        )}
        {answers.map((a, i) => {
          const label =
            Object.entries(a.bindings)
              .map(([v, val]) => `${v} = ${val}`)
              .join(", ") || "proven";
          const isSel = a === selected;
          const conf = a.proof.confidence;
          return (
            <button
              key={i}
              onClick={() => onSelect(a)}
              className={`fade-up mb-2 block w-full border px-3 py-2 text-left transition-colors ${
                isSel
                  ? "border-select/70 bg-select/5"
                  : "border-line bg-bg/60 hover:border-dim"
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
                <span className="shrink-0 text-[11px] tabular-nums text-dim">
                  {conf.toFixed(2)}
                </span>
              </div>
              <div className="mt-1.5 h-0.5 overflow-hidden bg-line">
                <div
                  className="h-full bg-proof transition-[width]"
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
