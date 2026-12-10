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

/** Linear blend of two hex colors. */
function lerpColor(a: string, b: string, t: number): string {
  const pa = parseInt(a.replace("#", ""), 16);
  const pb = parseInt(b.replace("#", ""), 16);
  const ch = (sa: number, sb: number) => Math.round(sa + (sb - sa) * t);
  const r = ch((pa >> 16) & 255, (pb >> 16) & 255);
  const g = ch((pa >> 8) & 255, (pb >> 8) & 255);
  const bl = ch(pa & 255, pb & 255);
  return `#${((r << 16) | (g << 8) | bl).toString(16).padStart(6, "0")}`;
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
 * Grow one branching filament from (x,y) heading `ang`, wavering as it goes,
 * budding child branches that bud twigs. All jitter is hash-seeded off `seed`,
 * so the arbor is stable frame to frame while its root follows the layout.
 * Returns nothing — strokes directly, widths tapering with depth.
 */
function growBranch(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  ang: number,
  len: number,
  depth: number,
  seed: string,
  width: number,
): void {
  const segs = 4;
  let px = x;
  let py = y;
  let a = ang;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(px, py);
  const pts: [number, number, number][] = [];
  for (let i = 1; i <= segs; i++) {
    a += (hash01(seed + "a" + i) - 0.5) * 0.9;
    px += Math.cos(a) * (len / segs);
    py += Math.sin(a) * (len / segs);
    ctx.lineTo(px, py);
    pts.push([px, py, a]);
  }
  ctx.stroke();
  if (depth <= 0) return;
  // Bud 2 children partway along, forking off at an angle.
  for (let b = 0; b < 2; b++) {
    const at = pts[Math.min(segs - 1, 1 + b)];
    if (!at) continue;
    const side = hash01(seed + "s" + b) > 0.5 ? 1 : -1;
    const childAng = at[2] + side * (0.55 + hash01(seed + "c" + b) * 0.7);
    growBranch(
      ctx,
      at[0],
      at[1],
      childAng,
      len * (0.45 + hash01(seed + "l" + b) * 0.2),
      depth - 1,
      seed + "b" + b,
      Math.max(0.3, width * 0.6),
    );
  }
}

/**
 * The knowledge graph drawn the way connectome renders are drawn: tiny somas,
 * and all the ink in fine interpenetrating arbors. Each entity grows branching
 * filaments TOWARD its actual neighbors, so where two entities are connected
 * by a fact their dendrites tangle mid-edge — the structure you see is the
 * structure the reasoner walks. Two alternating inks give the interleaved
 * two-tone look of real connectome imagery. At rest the tissue murmurs with
 * faint synaptic noise; selecting an answer glides the camera to frame the
 * proof's subgraph (focus + context, never losing the whole) and an action
 * potential then fires along the chain in deduction order, over and over,
 * while everything off-path recedes.
 */
export default function GraphView({ graph, highlight, width, height, theme }: Props) {
  const fgRef = useRef<ForceGraphMethods<FGNode, FGLink> | undefined>(undefined);

  // The canvas can't use CSS variables; read the theme's live values once per switch.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const c = useMemo(() => themeColors(), [theme]);
  const isDark = theme !== "porcelain";
  // Two idle inks, hash-assigned per entity: the connectome two-tone.
  const inkA = useMemo(() => lerpColor(c.dim, c.focus, 0.35), [c]);
  const inkB = useMemo(() => lerpColor(c.dim, c.select, 0.3), [c]);

  // react-force-graph mutates its data; hand it a copy keyed to the payload.
  const data = useMemo(
    () => ({
      nodes: graph.nodes.map((n) => ({ ...n })) as FGNode[],
      links: graph.links.map((l) => ({ ...l })) as FGLink[],
    }),
    [graph],
  );

  // id → live node object (the library writes x/y into these).
  const nodesById = useMemo(() => {
    const m = new Map<string, FGNode>();
    for (const n of data.nodes) m.set(n.id, n);
    return m;
  }, [data]);

  // id → neighbor ids (deduped), for growing dendrites toward real connections.
  const neighbors = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const l of data.links) {
      const s = endpointId(l.source);
      const t = endpointId(l.target);
      if (!m.has(s)) m.set(s, []);
      if (!m.has(t)) m.set(t, []);
      if (!m.get(s)!.includes(t)) m.get(s)!.push(t);
      if (!m.get(t)!.includes(s)) m.get(t)!.push(s);
    }
    return m;
  }, [data]);

  useEffect(() => {
    const t = setTimeout(() => fgRef.current?.zoomToFit(400, 120), 500);
    return () => clearTimeout(t);
  }, [data]);

  // Re-center when the canvas is resized (a side pane opened or closed).
  useEffect(() => {
    const t = setTimeout(() => fgRef.current?.zoomToFit(300, 120), 250);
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

  // Focus + context: one gentle glide to frame the proof's subgraph, keeping
  // the rest of the tissue visible around it. (Per-hop camera chasing is
  // deliberately avoided — it disorients.)
  useEffect(() => {
    const fg = fgRef.current;
    if (!fg) return;
    if (!active || !highlight) {
      fg.zoomToFit(600, 120);
      return;
    }
    const t = setTimeout(() => {
      const pts = [...highlight.entities]
        .map((id) => nodesById.get(id))
        .filter((n): n is FGNode => n !== undefined && n.x !== undefined);
      if (pts.length === 0) return;
      const xs = pts.map((n) => n.x ?? 0);
      const ys = pts.map((n) => n.y ?? 0);
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
      const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
      const spanX = Math.max(...xs) - Math.min(...xs) + 160;
      const spanY = Math.max(...ys) - Math.min(...ys) + 160;
      const k = Math.min(width / spanX, height / spanY, 3.2);
      fg.centerAt(cx, cy, 700);
      fg.zoom(k, 700);
    }, 150);
    return () => clearTimeout(t);
  }, [active, highlight, nodesById, width, height]);

  // The thought: fire the proof's facts in deduction order, then let it echo.
  useEffect(() => {
    if (!active || !highlight) return;
    const chain = highlight.order
      .map((factId) => data.links.find((l) => l.factId === factId))
      .filter((l): l is FGLink => l !== undefined);
    if (chain.length === 0) return;

    const timers: ReturnType<typeof setTimeout>[] = [];
    const fire = () => {
      chain.forEach((link, i) => {
        timers.push(setTimeout(() => fgRef.current?.emitParticle(link), i * 300));
      });
    };
    fire();
    const sweep = setInterval(fire, Math.max(2600, chain.length * 300 + 1600));
    return () => {
      timers.forEach(clearTimeout);
      clearInterval(sweep);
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
      linkCurvature={0}
      linkColor={() => "rgba(0,0,0,0)"}
      linkWidth={0.1}
      linkDirectionalArrowLength={0}
      linkDirectionalParticles={(l) => (litFact(l) ? 1 : 0)}
      linkDirectionalParticleWidth={(l) => (litFact(l) ? 3.2 : 2)}
      linkDirectionalParticleSpeed={0.0085}
      linkDirectionalParticleColor={(l) => (litFact(l) ? c.proof : alpha(c.muted, 0.6))}
      linkLabel={(l) =>
        `${endpointId(l.source)} — ${l.relation} → ${endpointId(l.target)}  (${l.confidence.toFixed(2)})`
      }
      linkCanvasObjectMode={() => "after"}
      linkCanvasObject={(link, ctx, globalScale) => {
        // Relation names ride the firing connections.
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
        ctx.fillStyle = alpha(c.bg, 0.92);
        ctx.fillRect(mx - w / 2 - 4 / globalScale, my - fontSize * 0.85, w + 8 / globalScale, fontSize * 1.7);
        ctx.fillStyle = c.fg;
        ctx.fillText(label, mx, my);
      }}
      nodeLabel={(n) => `${n.id} — ${n.degree} fact${n.degree === 1 ? "" : "s"}`}
      nodeCanvasObject={(node, ctx, globalScale) => {
        const lit = litNode(node.id);
        const faded = active && !lit;
        const isEvent = node.id.startsWith("show:") || node.id.startsWith("event:");
        const x = node.x ?? 0;
        const y = node.y ?? 0;
        const seed = hash01(node.id);
        const r = Math.min(2.2 + node.degree * 0.45, 4.5);
        const idleInk = seed > 0.5 ? inkA : inkB;
        const ink = lit ? c.proof : idleInk;

        ctx.save();
        if (isDark) ctx.globalCompositeOperation = "lighter";
        const arborAlpha = lit ? 0.5 : faded ? 0.07 : 0.26;
        ctx.strokeStyle = alpha(ink, arborAlpha);
        ctx.lineCap = "round";

        // Dendrites reach toward the entity's REAL neighbors, so connected
        // arbors interpenetrate mid-edge: the tangle is the data.
        const nbrs = neighbors.get(node.id) ?? [];
        for (const nid of nbrs) {
          const other = nodesById.get(nid);
          if (!other || other.x === undefined) continue;
          const dx = (other.x ?? 0) - x;
          const dy = (other.y ?? 0) - y;
          const dist = Math.hypot(dx, dy);
          const ang = Math.atan2(dy, dx);
          growBranch(
            ctx,
            x + Math.cos(ang) * r,
            y + Math.sin(ang) * r,
            ang,
            dist * 0.58,
            2,
            node.id + "→" + nid,
            0.75,
          );
        }
        // A few free processes so sparse nodes still look alive.
        const free = nbrs.length < 3 ? 3 : 1;
        for (let i = 0; i < free; i++) {
          const ang = seed * Math.PI * 2 + (i * Math.PI * 2) / (free + 1) + 0.9;
          growBranch(ctx, x, y, ang, 26 + hash01(node.id + "f" + i) * 18, 1, node.id + "F" + i, 0.6);
        }

        // Soma: small, bright, breathing faintly while it fires.
        if (faded) ctx.globalAlpha = 0.25;
        const pulse = lit ? 1 + 0.12 * Math.sin(performance.now() / 320 + seed * 7) : 1;
        const haloR = r * (lit ? 4 : 2.6) * pulse;
        const halo = ctx.createRadialGradient(x, y, r * 0.2, x, y, haloR);
        halo.addColorStop(0, alpha(ink, lit ? 0.55 : 0.3));
        halo.addColorStop(1, alpha(ink, 0));
        ctx.beginPath();
        ctx.arc(x, y, haloR, 0, 2 * Math.PI);
        ctx.fillStyle = halo;
        ctx.fill();

        ctx.beginPath();
        if (isEvent) {
          // Events are diamonds: happenings, not things.
          ctx.moveTo(x, y - r * 1.4);
          ctx.lineTo(x + r * 1.4, y);
          ctx.lineTo(x, y + r * 1.4);
          ctx.lineTo(x - r * 1.4, y);
          ctx.closePath();
        } else {
          ctx.arc(x, y, r, 0, 2 * Math.PI);
        }
        const body = ctx.createRadialGradient(x - r * 0.25, y - r * 0.25, 0, x, y, r * (isEvent ? 1.4 : 1));
        body.addColorStop(0, alpha(lerpColor(ink, "#ffffff", isDark ? 0.45 : 0.2), 1));
        body.addColorStop(1, alpha(ink, lit ? 0.95 : 0.8));
        ctx.fillStyle = body;
        ctx.fill();

        // Labels composite normally so they stay crisp.
        ctx.globalCompositeOperation = "source-over";
        const fontSize = 11 / globalScale;
        ctx.font = `${lit ? 600 : 400} ${fontSize}px "JetBrains Mono Variable", ui-monospace, monospace`;
        ctx.textAlign = "center";
        ctx.textBaseline = "top";
        ctx.fillStyle = lit ? c.fg : faded ? alpha(c.dim, 0.55) : c.muted;
        ctx.fillText(node.id, x, y + r + 8 / globalScale);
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
