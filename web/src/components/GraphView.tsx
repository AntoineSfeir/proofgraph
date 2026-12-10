import { useEffect, useMemo, useRef } from "react";
import ForceGraph2D, { type ForceGraphMethods } from "react-force-graph-2d";
import type { GraphPayload } from "../types";
import type { ProofHighlight } from "../proof";

interface Props {
  graph: GraphPayload;
  highlight: ProofHighlight | null;
  width: number;
  height: number;
}

const NODE_DIM = "#566070";
const NODE_LIT = "#10b981";
const NODE_RING = "#0c0e12";
const LINK_DIM = "#242c3a";
const LINK_LIT = "#10b981";
const TEXT = "#aeb7c7";
const TEXT_FADED = "#454e5e";
const LABEL_LIT = "#6ee7b7";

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
export default function GraphView({ graph, highlight, width, height }: Props) {
  const fgRef = useRef<ForceGraphMethods<FGNode, FGLink> | undefined>(undefined);

  // react-force-graph mutates its data; hand it a copy keyed to the payload.
  const data = useMemo(
    () => ({
      nodes: graph.nodes.map((n) => ({ ...n })) as FGNode[],
      links: graph.links.map((l) => ({ ...l })) as FGLink[],
    }),
    [graph],
  );

  useEffect(() => {
    const t = setTimeout(() => fgRef.current?.zoomToFit(400, 80), 500);
    return () => clearTimeout(t);
  }, [data]);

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
      linkCurvature={0.12}
      linkColor={(l) => (litFact(l) ? LINK_LIT : LINK_DIM)}
      linkWidth={(l) => (litFact(l) ? 2 : 1)}
      linkLineDash={(l) => (active && !litFact(l) ? [2, 3] : null)}
      linkDirectionalArrowLength={(l) => (litFact(l) ? 5 : 3.5)}
      linkDirectionalArrowRelPos={0.92}
      linkDirectionalParticles={(l) => (litFact(l) ? 2 : 0)}
      linkDirectionalParticleWidth={2.6}
      linkDirectionalParticleSpeed={0.0065}
      linkDirectionalParticleColor={() => LINK_LIT}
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
        ctx.fillStyle = "rgba(12, 14, 18, 0.85)";
        ctx.fillRect(mx - w / 2 - 3 / globalScale, my - fontSize * 0.75, w + 6 / globalScale, fontSize * 1.5);
        ctx.fillStyle = LABEL_LIT;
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
          ctx.shadowColor = NODE_LIT;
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
        ctx.fillStyle = lit ? NODE_LIT : NODE_DIM;
        ctx.fill();
        ctx.shadowBlur = 0;

        // 2px surface ring so overlapping marks stay separable.
        ctx.lineWidth = 2 / globalScale;
        ctx.strokeStyle = NODE_RING;
        ctx.stroke();

        const fontSize = 11 / globalScale;
        ctx.font = `${lit ? 600 : 400} ${fontSize}px "JetBrains Mono Variable", ui-monospace, monospace`;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillStyle = lit ? TEXT : faded ? TEXT_FADED : TEXT;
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
