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
      <div className="border-b border-edge p-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(goal);
          }}
        >
          <label className="mb-1.5 flex items-baseline justify-between text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500">
            Prove a goal
            <span className="font-normal normal-case tracking-normal text-slate-600">
              ?terms are variables
            </span>
          </label>
          <div className="flex gap-2">
            <input
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              spellCheck={false}
              autoComplete="off"
              className="min-w-0 flex-1 rounded-md border border-slate-700 bg-surface px-2.5 py-1.5 font-mono text-[13px] text-slate-200 placeholder-slate-600 shadow-inner outline-none transition-colors focus:border-focus focus:ring-1 focus:ring-focus/40"
              placeholder="subject relation object"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded-md bg-focus px-3.5 py-1.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-sky-500 active:bg-sky-600 disabled:opacity-50"
            >
              {busy ? "proving…" : "prove"}
            </button>
          </div>
        </form>
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {EXAMPLES.map((ex) => (
            <button
              key={ex}
              onClick={() => {
                setGoal(ex);
                void run(ex);
              }}
              className="rounded-full border border-slate-700/70 bg-surface px-2 py-0.5 font-mono text-[10.5px] text-slate-400 transition-colors hover:border-slate-500 hover:text-slate-200"
            >
              {ex}
            </button>
          ))}
        </div>
        {error && (
          <div className="mt-2 rounded border border-red-900/60 bg-red-950/40 px-2 py-1 text-xs text-red-300">
            {error}
          </div>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {!asked && !busy && (
          <div className="mt-6 px-2 text-center text-[13px] leading-relaxed text-slate-500">
            Ask for something the graph must <em>prove</em>, not guess.
            <br />
            <span className="text-slate-600">
              Try a chip above — the first one needs three hops.
            </span>
          </div>
        )}
        {asked && answers.length === 0 && !busy && (
          <div className="mt-6 px-2 text-center text-[13px] leading-relaxed text-slate-500">
            No proof found.
            <br />
            <span className="text-slate-600">
              ProofGraph answers only what it can prove from sourced facts.
            </span>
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
              className={`fade-up mb-2 block w-full rounded-lg border px-3 py-2 text-left transition-all ${
                isSel
                  ? "border-select/70 bg-amber-950/25 shadow-[0_0_0_1px_rgba(217,119,6,0.25)]"
                  : "border-slate-800 bg-surface/70 hover:border-slate-600"
              }`}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span
                  className={`truncate font-mono text-[13px] font-medium ${
                    isSel ? "text-amber-100" : "text-slate-200"
                  }`}
                >
                  {label}
                </span>
                <span className="shrink-0 text-[11px] tabular-nums text-slate-500">
                  {conf.toFixed(2)}
                </span>
              </div>
              <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full bg-proof transition-[width]"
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
