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
    <div className="flex h-full flex-col border-l border-slate-800 bg-slate-900">
      <div className="flex items-center justify-between border-b border-slate-800 px-3 py-2">
        <div className="truncate text-xs font-mono text-slate-400">{focus.path}</div>
        <button
          onClick={onClose}
          className="ml-2 rounded px-2 py-0.5 text-xs text-slate-400 hover:bg-slate-800 hover:text-slate-200"
        >
          close
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {error && <div className="text-sm text-red-400">{error}</div>}
        {text === null && !error && (
          <div className="text-sm text-slate-500">loading…</div>
        )}
        {text !== null && (
          <pre className="whitespace-pre-wrap font-serif text-sm leading-relaxed text-slate-300">
            {text.slice(0, focus.start)}
            <mark
              ref={markRef}
              className="rounded bg-amber-700/50 px-0.5 text-amber-100"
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
