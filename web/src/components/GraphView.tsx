import { useEffect, useMemo, useRef } from "react";
import ForceGraph2D, { type ForceGraphMethods } from "react-force-graph-2d";
import type { GraphLink, GraphPayload } from "../types";
import type { ProofHighlight } from "../proof";
import { themeColors } from "../theme";

interface Props {
  graph: GraphPayload;
  highlight: ProofHighlight | null;
  width: number;
  height: number;
  /** Current theme id — canvas colors are re-read when it changes. */
  theme: string;
  /** Click an entity to inspect its facts. */
  onNodeClick?: (id: string) => void;
  /** Click a fact's edge to jump to its evidence. */
  onLinkClick?: (link: GraphLink) => void;
}

/** hex → rgba string for canvas fills that need transparency. */
function alpha(hex: string, a: number): string {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

interface FGNode {
  id: string;
  degree: number;
  x?: number;
  y?: number;
}

interface FGLink {
  source: string | FGNode;
  target: string | FGNode;
  relation: string;
  factId: number;
  confidence: number;
}

function endpointId(end: string | FGNode): string {
  return typeof end === "string" ? end : end.id;
}

function endpoint(end: string | FGNode): FGNode | null {
  return typeof end === "string" ? null : end;
}

/**
 * Force-directed knowledge-graph explorer.
 * With a proof selected: its edges run animated particles, its nodes glow,
 * relation names appear on the proof edges, and everything else recedes.
 */
export default function GraphView({
  graph,
  highlight,
  width,
  height,
  theme,
  onNodeClick,
  onLinkClick,
}: Props) {
  const fgRef = useRef<ForceGraphMethods<FGNode, FGLink> | undefined>(undefined);

  // The canvas can't use CSS variables; read the theme's live values once per switch.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const c = useMemo(() => themeColors(), [theme]);

  // react-force-graph mutates its data; hand it a copy keyed to the payload.
  const data = useMemo(
    () => ({
      nodes: graph.nodes.map((n) => ({ ...n })) as FGNode[],
      links: graph.links.map((l) => ({ ...l })) as FGLink[],
    }),
    [graph],
  );

  useEffect(() => {
    const t = setTimeout(() => fgRef.current?.zoomToFit(400, 100), 500);
    return () => clearTimeout(t);
  }, [data]);

  // Re-center when the canvas is resized (a side pane opened or closed).
  useEffect(() => {
    const t = setTimeout(() => fgRef.current?.zoomToFit(300, 100), 250);
    return () => clearTimeout(t);
  }, [width, height]);

  const active = highlight !== null && highlight.factIds.size > 0;
  const litFact = (l: FGLink) => active && highlight.factIds.has(l.factId);
  const litNode = (id: string) => active && highlight.entities.has(id);

  return (
    <ForceGraph2D<FGNode, FGLink>
      ref={fgRef}
      width={width}
      height={height}
      graphData={data}
      backgroundColor="rgba(0,0,0,0)"
      enableNodeDrag={true}
      onNodeClick={(n) => onNodeClick?.(n.id)}
      onLinkClick={(l) => {
        const full = graph.links.find((gl) => gl.factId === l.factId);
        if (full) onLinkClick?.(full);
      }}
      linkCurvature={0.12}
      linkColor={(l) => (litFact(l) ? c.proof : c.line)}
      linkWidth={(l) => (litFact(l) ? 2 : 1)}
      linkLineDash={(l) => (active && !litFact(l) ? [2, 3] : null)}
      linkDirectionalArrowLength={(l) => (litFact(l) ? 5 : 3.5)}
      linkDirectionalArrowRelPos={0.92}
      linkDirectionalParticles={(l) => (litFact(l) ? 2 : 0)}
      linkDirectionalParticleWidth={2.6}
      linkDirectionalParticleSpeed={0.0065}
      linkDirectionalParticleColor={() => c.proof}
      linkLabel={(l) =>
        `${endpointId(l.source)} — ${l.relation} → ${endpointId(l.target)}  (${l.confidence.toFixed(2)})`
      }
      linkCanvasObjectMode={() => "after"}
      linkCanvasObject={(link, ctx, globalScale) => {
        // Relation names ride the proof edges.
        if (!litFact(link)) return;
        const a = endpoint(link.source);
        const b = endpoint(link.target);
        if (!a || !b) return;
        const mx = ((a.x ?? 0) + (b.x ?? 0)) / 2;
        const my = ((a.y ?? 0) + (b.y ?? 0)) / 2;
        const fontSize = 9.5 / globalScale;
        ctx.font = `500 ${fontSize}px ui-monospace, monospace`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const label = link.relation;
        const w = ctx.measureText(label).width;
        ctx.fillStyle = alpha(c.bg, 0.85);
        ctx.fillRect(mx - w / 2 - 3 / globalScale, my - fontSize * 0.75, w + 6 / globalScale, fontSize * 1.5);
        ctx.fillStyle = c.proof;
        ctx.fillText(label, mx, my);
      }}
      nodeLabel={(n) => `${n.id} — ${n.degree} fact${n.degree === 1 ? "" : "s"}`}
      nodeCanvasObject={(node, ctx, globalScale) => {
        const lit = litNode(node.id);
        const faded = active && !lit;
        const isEvent = node.id.startsWith("show:") || node.id.startsWith("event:");
        const r = Math.min(3.5 + node.degree * 0.9, 8);

        ctx.save();
        if (faded) ctx.globalAlpha = 0.4;

        if (lit) {
          ctx.shadowColor = c.proof;
          ctx.shadowBlur = 14;
        }
        ctx.beginPath();
        if (isEvent) {
          // Events are diamonds: happenings, not things.
          const x = node.x ?? 0;
          const y = node.y ?? 0;
          ctx.moveTo(x, y - r);
          ctx.lineTo(x + r, y);
          ctx.lineTo(x, y + r);
          ctx.lineTo(x - r, y);
          ctx.closePath();
        } else {
          ctx.arc(node.x ?? 0, node.y ?? 0, r, 0, 2 * Math.PI);
        }
        ctx.fillStyle = lit ? c.proof : c.dim;
        ctx.fill();
        ctx.shadowBlur = 0;

        // 2px surface ring so overlapping marks stay separable.
        ctx.lineWidth = 2 / globalScale;
        ctx.strokeStyle = c.bg;
        ctx.stroke();

        const fontSize = 11 / globalScale;
        ctx.font = `${lit ? 600 : 400} ${fontSize}px "JetBrains Mono Variable", ui-monospace, monospace`;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillStyle = lit ? c.fg : faded ? c.dim : c.muted;
        ctx.fillText(node.id, node.x ?? 0, (node.y ?? 0) + r + 3 / globalScale);
        ctx.restore();
      }}
      nodePointerAreaPaint={(node, color, ctx) => {
        // Hit target bigger than the mark.
        ctx.beginPath();
        ctx.arc(node.x ?? 0, node.y ?? 0, 12, 0, 2 * Math.PI);
        ctx.fillStyle = color;
        ctx.fill();
      }}
    />
  );
}
