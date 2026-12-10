import type { DocFocus, GraphLink, GraphPayload } from "../types";

interface Props {
  entity: string;
  graph: GraphPayload;
  onOpenSource: (focus: DocFocus) => void;
  onNavigate: (entity: string) => void;
  onClose: () => void;
}

function pretty(term: string): string {
  return term.replaceAll("_", " ");
}

function FactRow({
  link,
  direction,
  onOpenSource,
  onNavigate,
}: {
  link: GraphLink;
  direction: "out" | "in";
  onOpenSource: (focus: DocFocus) => void;
  onNavigate: (entity: string) => void;
}) {
  const other = direction === "out" ? link.target : link.source;
  const hasSource = link.sourceDoc !== null && link.spanStart !== null && link.spanEnd !== null;
  return (
    <div className="border-b border-hair px-4 py-2.5 last:border-b-0">
      <div className="flex items-baseline gap-1.5 text-[12.5px] leading-snug">
        {direction === "in" && (
          <button
            onClick={() => onNavigate(other)}
            className="font-medium text-fg underline-offset-2 hover:underline"
          >
            {other}
          </button>
        )}
        <span className="text-select">{pretty(link.relation)}</span>
        {direction === "out" && (
          <button
            onClick={() => onNavigate(other)}
            className="font-medium text-fg underline-offset-2 hover:underline"
          >
            {other}
          </button>
        )}
        <span className="ml-auto flex shrink-0 items-baseline gap-1.5">
          {(link.validFrom || link.validTo) && (
            <span className="text-[10px] tabular-nums text-dim" title="when this fact holds">
              {link.validFrom ?? "…"}→{link.validTo ?? ""}
            </span>
          )}
          <span className="text-[10.5px] tabular-nums text-dim">
            [{link.confidence.toFixed(2)}]
          </span>
        </span>
      </div>
      {hasSource ? (
        <button
          onClick={() =>
            onOpenSource({ path: link.sourceDoc!, start: link.spanStart!, end: link.spanEnd! })
          }
          className="mt-1 block w-full rounded-md border-l-2 border-line bg-raised/70 px-2.5 py-1 text-left text-[11.5px] leading-snug text-muted transition-colors hover:border-select/70 hover:text-fg"
          title={`Open ${link.sourceDoc} at the cited passage`}
        >
          <span className="font-serif italic">“{link.evidenceQuote}”</span>
          <span className="mt-0.5 block text-[10px] text-dim">
            {link.sourceDoc?.split("/").pop()}
          </span>
        </button>
      ) : (
        <div className="mt-0.5 text-[10.5px] text-dim">asserted without a document</div>
      )}
    </div>
  );
}

/**
 * Everything the graph knows about one entity: each stored fact that touches
 * it, with its evidence one click away. Entity names inside rows navigate,
 * so the panel doubles as a browser for walking the graph fact by fact.
 */
export default function EntityPanel({ entity, graph, onOpenSource, onNavigate, onClose }: Props) {
  const out = graph.links.filter((l) => l.source === entity);
  const inc = graph.links.filter((l) => l.target === entity);
  const isEvent = entity.startsWith("show:") || entity.startsWith("event:");

  return (
    <div className="flex h-full flex-col bg-surface">
      <div className="flex items-center justify-between gap-2 border-b border-hair px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 rounded-full border border-focus/40 bg-focus/10 px-2 py-px text-[10px] font-semibold uppercase tracking-wide text-focus">
            {isEvent ? "event" : "entity"}
          </span>
          <span className="truncate text-[12.5px] font-medium text-fg">{entity}</span>
          <span className="shrink-0 text-[11px] text-dim">
            {out.length + inc.length} fact{out.length + inc.length === 1 ? "" : "s"}
          </span>
        </div>
        <button
          onClick={onClose}
          aria-label="Close entity panel"
          className="shrink-0 rounded-md px-2 py-1 text-xs text-muted transition-colors hover:bg-raised hover:text-fg"
        >
          ✕
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {out.length > 0 && (
          <div>
            <div className="border-b border-hair bg-raised/40 px-4 py-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-dim">
              {entity} …
            </div>
            {out.map((l) => (
              <FactRow
                key={l.factId}
                link={l}
                direction="out"
                onOpenSource={onOpenSource}
                onNavigate={onNavigate}
              />
            ))}
          </div>
        )}
        {inc.length > 0 && (
          <div>
            <div className="border-b border-hair bg-raised/40 px-4 py-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-dim">
              … {entity}
            </div>
            {inc.map((l) => (
              <FactRow
                key={l.factId}
                link={l}
                direction="in"
                onOpenSource={onOpenSource}
                onNavigate={onNavigate}
              />
            ))}
          </div>
        )}
        {out.length + inc.length === 0 && (
          <div className="p-4 font-sans text-xs text-dim">no stored facts touch this entity</div>
        )}
      </div>
    </div>
  );
}
