import { useEffect, useState } from "react";
import { fetchLineage } from "../api";
import type { Atom, LineageEvent, Rule } from "../types";

interface Props {
  onClose: () => void;
}

function atomStr(a: Atom): string {
  return `${a.subject} ${a.relation} ${a.object}`;
}

interface ValidationDetail {
  generation?: number;
  correct?: number;
  spurious?: number;
  baselineCorrect?: number;
  baselineSpurious?: number;
  reason?: string;
  shape?: string;
}

function EventRow({ e }: { e: LineageEvent }) {
  const d = (e.detail ?? {}) as ValidationDetail;
  let note = "";
  if (e.event === "validated") {
    note = `${d.baselineCorrect} → ${d.correct} correct, ${d.spurious} spurious`;
  } else if (e.event === "rejected") {
    note = d.reason ?? "";
  } else if (e.event === "proposed" && d.shape) {
    note = d.shape;
  }
  const color =
    e.event === "activated" || e.event === "validated"
      ? "text-proof"
      : e.event === "rejected"
        ? "text-select"
        : "text-dim";
  return (
    <div className="flex items-baseline gap-2 text-[11px] leading-relaxed">
      <span className="shrink-0 tabular-nums text-dim">{e.createdAt}</span>
      <span className={`shrink-0 ${color}`}>{e.event}</span>
      {note && <span className="truncate text-muted">{note}</span>}
      {d.generation !== undefined && (
        <span className="ml-auto shrink-0 text-dim">gen {d.generation}</span>
      )}
    </div>
  );
}

/**
 * The rulebook with its receipts: every rule, active or rejected, with the
 * empirical history that earned (or denied) its place.
 */
export default function RulesPanel({ onClose }: Props) {
  const [rules, setRules] = useState<Rule[] | null>(null);
  const [events, setEvents] = useState<LineageEvent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);

  useEffect(() => {
    fetchLineage()
      .then((d) => {
        setRules(d.rules);
        setEvents(d.events);
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, []);

  const active = rules?.filter((r) => r.status === "active") ?? [];
  const rest = rules?.filter((r) => r.status !== "active") ?? [];

  return (
    <div className="flex h-full flex-col bg-surface">
      <div className="flex items-center justify-between gap-2 border-b border-hair px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-[0.16em] text-muted">
            rulebook
          </span>
          {rules && (
            <span className="text-[11px] text-dim">
              {active.length} active · {rest.length} archived
            </span>
          )}
        </div>
        <button
          onClick={onClose}
          aria-label="Close rules panel"
          className="rounded-md px-2 py-1 text-xs text-muted transition-colors hover:bg-raised hover:text-fg"
        >
          ✕
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {error && (
          <div className="m-3 rounded-lg border border-red-900/60 bg-red-950/30 px-3 py-2 font-sans text-xs text-red-300">
            {error}
          </div>
        )}
        {rules === null && !error && (
          <div className="p-4 text-xs text-dim">loading…</div>
        )}
        {[...active, ...rest].map((r) => {
          const mine = events.filter((e) => e.ruleId === r.id);
          const isOpen = open === r.id;
          const isActive = r.status === "active";
          return (
            <div key={r.id} className="border-b border-hair">
              <button
                onClick={() => setOpen(isOpen ? null : r.id)}
                className="block w-full px-4 py-2.5 text-left transition-colors hover:bg-raised/60"
              >
                <div className="flex items-center gap-2">
                  <span className={isActive ? "text-proof" : "text-dim"}>
                    {isActive ? "●" : "○"}
                  </span>
                  <span className={`truncate text-[12.5px] font-medium ${isActive ? "text-fg" : "text-muted"}`}>
                    {r.name}
                  </span>
                  <span className="ml-auto flex shrink-0 items-center gap-1.5 text-[10px]">
                    <span className="rounded-full border border-line px-2 py-px text-dim">
                      {r.origin}
                    </span>
                    <span
                      className={`rounded-full border px-2 py-px ${
                        isActive
                          ? "border-proof/40 text-proof"
                          : "border-line text-dim"
                      }`}
                    >
                      {r.status}
                    </span>
                  </span>
                </div>
                <div className="mt-1 pl-5 text-[11.5px] leading-relaxed text-muted">
                  {atomStr(r.head)}
                  <span className="text-dim"> ⟸ </span>
                  {r.body.map((b, i) => (
                    <span key={i}>
                      {i > 0 && <span className="text-dim"> ∧ </span>}
                      {atomStr(b)}
                    </span>
                  ))}
                  <span className="ml-2 tabular-nums text-dim">[{r.confidence.toFixed(2)}]</span>
                </div>
              </button>
              {isOpen && mine.length > 0 && (
                <div className="fade-up space-y-0.5 border-t border-line/60 bg-bg/50 px-4 py-2 pl-9">
                  {mine.map((e, i) => (
                    <EventRow key={i} e={e} />
                  ))}
                </div>
              )}
            </div>
          );
        })}
        {rules !== null && rules.length === 0 && (
          <div className="p-4 text-xs leading-relaxed text-dim">
            No rules yet. Load the hand-written set, or let the system earn its
            own: <span className="text-muted">npx tsx src/cli.ts evolve</span>
          </div>
        )}
      </div>
    </div>
  );
}
