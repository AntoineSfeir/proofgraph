import { useEffect, useMemo, useRef } from "react";
import ForceGraph2D, { type ForceGraphMethods } from "react-force-graph-2d";
import type { GraphPayload } from "../types";
import type { ProofHighlight } from "../proof";
import { themeColors } from "../theme";

interface Props {
  graph: GraphPayload;
  highlight: ProofHighlight | null;
  width: number;
  height: number;
  /** Current theme id — canvas colors are re-read when it changes. */
  theme: string;
}

/** hex → rgba string for canvas fills that need transparency. */
function alpha(hex: string, a: number): string {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

/** Deterministic hash → [0,1), stable per string. Keeps the anatomy still. */
function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10000) / 10000;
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
 * The knowledge graph drawn as tissue: every entity is a neuron — a glowing
 * soma with its own fixed set of dendrites — and every fact is an axon.
 * At rest the network murmurs (faint random synaptic pulses). Select an
 * answer and the proof path fires in deduction order, an action potential
 * hopping fact to fact, while everything off-path recedes.
 */
export default function GraphView({ graph, highlight, width, height, theme }: Props) {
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
    const t = setTimeout(() => fgRef.current?.zoomToFit(400, 130), 500);
    return () => clearTimeout(t);
  }, [data]);

  // Re-center when the canvas is resized (a side pane opened or closed).
  useEffect(() => {
    const t = setTimeout(() => fgRef.current?.zoomToFit(300, 130), 250);
    return () => clearTimeout(t);
  }, [width, height]);

  const active = highlight !== null && highlight.factIds.size > 0;
  const litFact = (l: FGLink) => active && highlight.factIds.has(l.factId);
  const litNode = (id: string) => active && highlight.entities.has(id);

  // Resting activity: faint synaptic pulses wander the network while idle.
  useEffect(() => {
    if (active) return;
    const id = setInterval(() => {
      const links = data.links;
      if (links.length === 0) return;
      const l = links[Math.floor(Math.random() * links.length)];
      if (l) fgRef.current?.emitParticle(l);
    }, 700);
    return () => clearInterval(id);
  }, [active, data]);

  // The thought: fire the proof's facts in deduction order, then let it
  // echo — a fresh action potential sweeps the chain every few seconds.
  useEffect(() => {
    if (!active || !highlight) return;
    const chain = highlight.order
      .map((factId) => data.links.find((l) => l.factId === factId))
      .filter((l): l is FGLink => l !== undefined);
    if (chain.length === 0) return;

    const timers: ReturnType<typeof setTimeout>[] = [];
    let sweep: ReturnType<typeof setInterval> | null = null;

    const fire = () => {
      chain.forEach((link, i) => {
        timers.push(setTimeout(() => fgRef.current?.emitParticle(link), i * 300));
      });
    };
    fire();
    sweep = setInterval(fire, Math.max(2600, chain.length * 300 + 1600));

    return () => {
      timers.forEach(clearTimeout);
      if (sweep) clearInterval(sweep);
    };
  }, [active, highlight, data]);

  return (
    <ForceGraph2D<FGNode, FGLink>
      ref={fgRef}
      width={width}
      height={height}
      graphData={data}
      backgroundColor="rgba(0,0,0,0)"
      enableNodeDrag={true}
      linkCurvature={(l) => 0.08 + hash01(`${l.factId}`) * 0.18}
      linkColor={(l) => (litFact(l) ? alpha(c.proof, 0.9) : alpha(c.dim, active ? 0.25 : 0.45))}
      linkWidth={(l) => (litFact(l) ? 1.8 : 1)}
      linkDirectionalArrowLength={(l) => (litFact(l) ? 5 : 3.5)}
      linkDirectionalArrowRelPos={0.92}
      linkDirectionalParticles={(l) => (litFact(l) ? 1 : 0)}
      linkDirectionalParticleWidth={(l) => (litFact(l) ? 3 : 2)}
      linkDirectionalParticleSpeed={0.0085}
      linkDirectionalParticleColor={(l) => (litFact(l) ? c.proof : alpha(c.muted, 0.7))}
      linkLabel={(l) =>
        `${endpointId(l.source)} — ${l.relation} → ${endpointId(l.target)}  (${l.confidence.toFixed(2)})`
      }
      linkCanvasObjectMode={() => "after"}
      linkCanvasObject={(link, ctx, globalScale) => {
        // Relation names ride the firing axons.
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
        const x = node.x ?? 0;
        const y = node.y ?? 0;
        const seed = hash01(node.id);
        const ink = lit ? c.proof : c.dim;

        ctx.save();
        if (faded) ctx.globalAlpha = 0.25;

        // Dendrites: a fixed arbor per neuron, rooted under the soma.
        const arms = 5 + Math.round(seed * 2);
        ctx.lineCap = "round";
        ctx.lineWidth = 0.55;
        ctx.strokeStyle = alpha(ink, lit ? 0.4 : 0.3);
        for (let i = 0; i < arms; i++) {
          const ang = seed * Math.PI * 2 + (i * Math.PI * 2) / arms + hash01(node.id + i) * 0.5;
          const len = r * (1.6 + hash01(node.id + "L" + i) * 1.0);
          const bend = (hash01(node.id + "B" + i) - 0.5) * r;
          ctx.beginPath();
          ctx.moveTo(x + Math.cos(ang) * r * 0.5, y + Math.sin(ang) * r * 0.5);
          ctx.quadraticCurveTo(
            x + Math.cos(ang) * (r + len * 0.5) + Math.sin(ang) * bend * 0.4,
            y + Math.sin(ang) * (r + len * 0.5) - Math.cos(ang) * bend * 0.4,
            x + Math.cos(ang) * (r + len),
            y + Math.sin(ang) * (r + len),
          );
          ctx.stroke();
        }

        // Halo: the neuron's field, breathing slightly while it fires.
        const pulse = lit ? 1 + 0.12 * Math.sin(performance.now() / 320 + seed * 7) : 1;
        const haloR = r * (lit ? 3 : 2.1) * pulse;
        const halo = ctx.createRadialGradient(x, y, r * 0.3, x, y, haloR);
        halo.addColorStop(0, alpha(ink, lit ? 0.5 : 0.22));
        halo.addColorStop(1, alpha(ink, 0));
        ctx.beginPath();
        ctx.arc(x, y, haloR, 0, 2 * Math.PI);
        ctx.fillStyle = halo;
        ctx.fill();

        // Soma: bright nucleus inside a soft membrane.
        ctx.beginPath();
        if (isEvent) {
          // Events are diamonds: happenings, not things.
          ctx.moveTo(x, y - r);
          ctx.lineTo(x + r, y);
          ctx.lineTo(x, y + r);
          ctx.lineTo(x - r, y);
          ctx.closePath();
        } else {
          ctx.arc(x, y, r, 0, 2 * Math.PI);
        }
        const body = ctx.createRadialGradient(x, y, 0, x, y, r);
        body.addColorStop(0, alpha(ink, 1));
        body.addColorStop(0.55, alpha(ink, 0.85));
        body.addColorStop(1, alpha(ink, 0.3));
        ctx.fillStyle = body;
        ctx.fill();

        const fontSize = 11 / globalScale;
        ctx.font = `${lit ? 600 : 400} ${fontSize}px "JetBrains Mono Variable", ui-monospace, monospace`;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillStyle = lit ? c.fg : faded ? c.dim : c.muted;
        ctx.fillText(node.id, x, y + r * 2.1 + 3 / globalScale);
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
