import { useEffect, useRef, useState } from "react";
import { fetchDoc } from "../api";
import type { DocFocus } from "../types";

interface Props {
  focus: DocFocus;
  onClose: () => void;
}

/** Shows a source document with the cited span highlighted and scrolled into view. */
export default function SourceViewer({ focus, onClose }: Props) {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const markRef = useRef<HTMLElement>(null);

  useEffect(() => {
    let cancelled = false;
    setText(null);
    setError(null);
    fetchDoc(focus.path)
      .then((d) => {
        if (!cancelled) setText(d.text);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [focus.path]);

  useEffect(() => {
    markRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [text, focus.start]);

  return (
    <div className="flex h-full flex-col border-l border-edge bg-panel">
      <div className="flex items-center justify-between gap-2 border-b border-edge px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 rounded border border-select/40 bg-amber-950/30 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-amber-200/90">
            source
          </span>
          <span className="truncate font-mono text-xs text-slate-400">{focus.path}</span>
        </div>
        <button
          onClick={onClose}
          aria-label="Close source viewer"
          className="shrink-0 rounded-md px-2 py-1 text-xs text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-200"
        >
          ✕
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-8 py-6">
        {error && (
          <div className="rounded border border-red-900/60 bg-red-950/40 px-3 py-2 text-sm text-red-300">
            {error}
          </div>
        )}
        {text === null && !error && (
          <div className="text-sm text-slate-500">loading…</div>
        )}
        {text !== null && (
          <pre className="mx-auto max-w-prose whitespace-pre-wrap font-serif text-[15px] leading-[1.75] text-slate-300">
            {text.slice(0, focus.start)}
            <mark
              ref={markRef}
              className="cite-mark rounded-sm bg-amber-500/25 px-0.5 py-px text-amber-100 shadow-[inset_0_-1px_0_rgba(217,119,6,0.8)]"
            >
              {text.slice(focus.start, focus.end)}
            </mark>
            {text.slice(focus.end)}
          </pre>
        )}
      </div>
    </div>
  );
}
