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
    <div className="flex h-full flex-col bg-surface">
      <div className="flex items-center justify-between gap-2 border-b border-hair px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 rounded-full border border-select/40 bg-select/10 px-2 py-px text-[10px] font-semibold uppercase tracking-wide text-select">
            source
          </span>
          <span className="truncate text-xs text-muted">{focus.path}</span>
        </div>
        <button
          onClick={onClose}
          aria-label="Close source viewer"
          className="shrink-0 rounded-md px-2 py-1 text-xs text-muted transition-colors hover:bg-raised hover:text-fg"
        >
          ✕
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-8 py-6">
        {error && (
          <div className="rounded-lg border border-red-900/60 bg-red-950/30 px-3 py-2 font-sans text-sm text-red-300">
            {error}
          </div>
        )}
        {text === null && !error && <div className="text-xs text-dim">loading…</div>}
        {text !== null && focus.end > focus.start && (
          <pre className="mx-auto max-w-prose whitespace-pre-wrap font-serif text-[15px] leading-[1.75] text-fg/90">
            {text.slice(0, focus.start)}
            <mark
              ref={markRef}
              className="cite-mark rounded-sm bg-select/25 px-0.5 py-px text-amber-100 shadow-[inset_0_-1px_0_rgba(217,119,6,0.8)]"
            >
              {text.slice(focus.start, focus.end)}
            </mark>
            {text.slice(focus.end)}
          </pre>
        )}
        {text !== null && focus.end <= focus.start && (
          // Browse mode: whole document, nothing cited.
          <pre className="mx-auto max-w-prose whitespace-pre-wrap font-serif text-[15px] leading-[1.75] text-fg/90">
            {text}
          </pre>
        )}
      </div>
    </div>
  );
}
