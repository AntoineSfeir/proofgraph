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

const SURFACE = "#0f172a";
const NODE_DIM = "#64748b";
const NODE_LIT = "#10b981"; // proof entities
const LINK_DIM = "#334155";
const LINK_LIT = "#10b981";
const TEXT = "#cbd5e1";
const TEXT_DIM = "#64748b";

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

/** Force-directed knowledge-graph explorer. Proof-relevant nodes/edges light up. */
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
    const t = setTimeout(() => fgRef.current?.zoomToFit(400, 60), 500);
    return () => clearTimeout(t);
  }, [data]);

  const hasHighlight = highlight !== null && highlight.factIds.size > 0;

  return (
    <ForceGraph2D<FGNode, FGLink>
      ref={fgRef}
      width={width}
      height={height}
      graphData={data}
      backgroundColor={SURFACE}
      enableNodeDrag={true}
      linkColor={(l) =>
        hasHighlight && highlight.factIds.has(l.factId) ? LINK_LIT : LINK_DIM
      }
      linkWidth={(l) => (hasHighlight && highlight.factIds.has(l.factId) ? 2 : 1)}
      linkDirectionalArrowLength={4}
      linkDirectionalArrowRelPos={0.95}
      linkLabel={(l) =>
        `${endpointId(l.source)} ${l.relation} ${endpointId(l.target)} (${l.confidence.toFixed(2)})`
      }
      nodeLabel={(n) => `${n.id} — ${n.degree} fact${n.degree === 1 ? "" : "s"}`}
      nodeCanvasObject={(node, ctx, globalScale) => {
        const lit = hasHighlight && highlight.entities.has(node.id);
        const r = Math.min(3 + node.degree, 8);
        ctx.beginPath();
        ctx.arc(node.x ?? 0, node.y ?? 0, r, 0, 2 * Math.PI);
        ctx.fillStyle = lit ? NODE_LIT : NODE_DIM;
        ctx.fill();
        // 2px surface ring so overlapping marks stay separable.
        ctx.lineWidth = 2 / globalScale;
        ctx.strokeStyle = SURFACE;
        ctx.stroke();

        const fontSize = 11 / globalScale;
        ctx.font = `${fontSize}px ui-sans-serif, system-ui`;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillStyle = lit || !hasHighlight ? TEXT : TEXT_DIM;
        ctx.fillText(node.id, node.x ?? 0, (node.y ?? 0) + r + 2 / globalScale);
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
