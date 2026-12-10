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
  const [error, setError] = useState<string | null>(null);

  async function run(g: string) {
    setBusy(true);
    setError(null);
    onSelect(null);
    try {
      // Underscores in entity names are handled server-side.
      const res = await ask(g.trim());
      onAnswers(res.answers);
      if (res.answers.length > 0) onSelect(res.answers[0] ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      onAnswers([]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-slate-800 p-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run(goal);
          }}
        >
          <label className="mb-1 block text-xs uppercase tracking-wide text-slate-500">
            Prove a goal <span className="normal-case">(?terms are variables)</span>
          </label>
          <div className="flex gap-2">
            <input
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              spellCheck={false}
              className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-800 px-2 py-1.5 font-mono text-sm text-slate-200 outline-none focus:border-sky-600"
              placeholder="subject relation object"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded bg-sky-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-sky-600 disabled:opacity-50"
            >
              {busy ? "…" : "prove"}
            </button>
          </div>
        </form>
        <div className="mt-2 flex flex-wrap gap-1">
          {EXAMPLES.map((ex) => (
            <button
              key={ex}
              onClick={() => {
                setGoal(ex);
                void run(ex);
              }}
              className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-slate-400 hover:bg-slate-700 hover:text-slate-200"
            >
              {ex}
            </button>
          ))}
        </div>
        {error && <div className="mt-2 text-xs text-red-400">{error}</div>}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {answers.length === 0 && !busy && (
          <div className="text-sm text-slate-500">
            No answers yet. ProofGraph only answers what it can prove.
          </div>
        )}
        {answers.map((a, i) => {
          const label =
            Object.entries(a.bindings)
              .map(([v, val]) => `${v} = ${val}`)
              .join(", ") || "proven";
          const isSel = a === selected;
          return (
            <button
              key={i}
              onClick={() => onSelect(a)}
              className={`mb-1.5 block w-full rounded border px-2 py-1.5 text-left text-sm transition-colors ${
                isSel
                  ? "border-amber-600 bg-amber-900/20 text-amber-100"
                  : "border-slate-800 bg-slate-800/50 text-slate-300 hover:border-slate-600"
              }`}
            >
              <span className="font-medium">{label}</span>
              <span className="ml-2 text-xs text-slate-500">
                conf {a.proof.confidence.toFixed(2)}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
