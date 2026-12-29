"use client";

import { useMotionValueEvent, type MotionValue } from "framer-motion";
import { useRef } from "react";

/*
 * A 240 x 340 sheet folded into a paper boat in five steps. The sheet is twelve facets
 * (front/back layer x left/right half x main/corner flap/brim). Each key pose places every
 * vertex; in-betweens are computed, so it runs both ways.
 *
 * y points down and the first crease is y = 0. `z` only tilts a face for shading.
 */

type Name = "A" | "M" | "C" | "I" | "J" | "K" | "T" | "U";
type Pose = Record<Name, [x: number, y: number, z?: number]>;

// The front layer's left half, for each of the six poses. Everything else is derived from it.
// A apex, C hat corner, M middle of the brim line, K the loose sheet corner, I/J mid-edge, T/U brim lip.
const FLAT: Pose = { A: [0, 0], M: [0, -120], C: [-120, -120], I: [0, -60], J: [-60, 0], K: [-120, 0], T: [0, -170], U: [-120, -170] };
const HALF: Pose = { A: [0, 0], M: [0, 120], C: [-120, 120], I: [0, 60], J: [-60, 0], K: [-120, 0], T: [0, 170], U: [-120, 170] };
const CORNERS: Pose = { ...HALF, J: HALF.I, K: HALF.M };
const HAT: Pose = { ...CORNERS, T: [0, 70], U: [-102, 70] };
const DIAMOND: Pose = { A: [0, 0, 6], M: [0, 170, 26], C: [-85, 85], I: [0, 85, 26], J: [0, 85, 26], K: [0, 170, 26], T: [0, 132, 26], U: [-64, 64, 5] };
const HULL: Pose = { A: [-166, 58], M: [0, 150, 42], C: [-84, 150], I: [0, 108, 42], J: [0, 108, 42], K: [0, 150, 42], T: [0, 130, 42], U: [-101, 130] };
const SAIL: Pose = { ...HULL, A: [0, -14], M: [0, 114, 30], C: [-66, 114], I: [0, 50, 30], J: [0, 50, 30], K: [0, 114, 30] };

// Closing the hat into a diamond, the two corners swing together underneath before the sides puff out.
const PINCH: Partial<Record<Name, [number, number]>> = { C: [64, 48], U: [49, 38] };

const mirror = (pose: Pose) =>
  Object.fromEntries(Object.entries(pose).map(([name, [x, y, z]]) => [name, [-x, y, z]])) as unknown as Pose;

type Kind = "main" | "corner" | "brim";
type Facet = { front: boolean; kind: Kind; names: Name[]; poses: Pose[]; rank: number[]; edges: [a: number, b: number, from: number][] };

const NAMES: Record<Kind, Name[]> = { main: ["A", "C", "M", "I"], corner: ["A", "C", "K", "J"], brim: ["C", "M", "T", "U"] };

// Which sides of a facet get an ink line, and from which fold onwards. Before its fold a crease is not there.
const EDGES: Record<Kind, Facet["edges"]> = {
  // Diagonal fold, brim crease, then the centre line that becomes the boat's keel and deck edge.
  main: [[0, 1, 1], [1, 2, 2], [2, 3, 3], [3, 0, 3]],
  corner: [[0, 1, 1], [1, 2, 1], [2, 3, 1], [3, 0, 1]],
  brim: [[0, 1, 2], [1, 2, 3], [2, 3, 0], [3, 0, 0]],
};

const FACETS: Facet[] = [true, false].flatMap((front) =>
  [false, true].flatMap((right) =>
    (["main", "corner", "brim"] as Kind[]).map((kind, order) => {
      // The front layer becomes the hull. The back layer hides behind it and rises as the sail.
      const boat = front || kind === "brim" ? HULL : SAIL;
      const left = [...(front ? [FLAT, HALF, CORNERS, HAT] : [HALF, HALF, CORNERS, HAT]), DIAMOND, boat];

      // Painter's order per pose, bigger is nearer.
      const flat = front ? order + 1 : order - 3;
      const hat = !front && kind === "brim" ? -5 : flat;
      const diamond = front ? 11 + order : -11 - order;
      const end = front ? 11 + order : kind === "brim" ? -13 : order - 2;
      return { front, kind, names: NAMES[kind], poses: right ? left.map(mirror) : left, rank: [flat, flat, flat, hat, diamond, end], edges: EDGES[kind] };
    }),
  ),
);

/** Receipt print, pinned to the paper: each segment is stored as weights of its facet's corners. */
const PRINT = FACETS.map(({ kind, names, poses }) => {
  const points = names.map((name) => poses[0][name]);
  const segments: number[][][] = [];
  for (let y = -150; y <= 150; y += 20) {
    const xs: number[] = [];
    points.forEach(([x1, y1], i) => {
      const [x2, y2] = points[(i + 1) % points.length];
      if (y1 !== y2 && y >= Math.min(y1, y2) && y < Math.max(y1, y2)) xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
    });
    if (xs.length < 2) continue;
    const from = Math.max(-94, Math.min(...xs));
    const to = Math.min(94, Math.max(...xs));
    if (to - from < 4) continue;
    segments.push(
      [from, to].map((x) => {
        if (kind === "brim") {
          const [c, m, , u] = points;
          const s = (x - c[0]) / (m[0] - c[0]);
          const t = (y - c[1]) / (u[1] - c[1]);
          return [(1 - s) * (1 - t), s * (1 - t), s * t, (1 - s) * t];
        }
        // Barycentric weights in the triangle (first three corners).
        const [a, b, c] = points;
        const det = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]);
        const wa = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / det;
        const wb = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / det;
        return [wa, wb, 1 - wa - wb, 0];
      }),
    );
  }
  return segments;
});

const CREASES: [step: number, lines: [number, number, number, number][]][] = [
  [0, [[-120, 0, 120, 0]]],
  [1, [[0, 0, -120, 120], [0, 0, 120, 120]]],
  [2, [[-120, 120, 120, 120]]],
  [3, [[0, 0, 0, 120]]],
];

// Zoom and vertical centre per pose, so the model stays framed as it shrinks.
const FRAME: [number, number][] = [[1, 0], [1.16, 82], [1.16, 82], [1.16, 66], [1.18, 85], [1.14, 68]];

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const ease = (v: number) => (v < 0.5 ? 4 * v * v * v : 1 - (-2 * v + 2) ** 3 / 2);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const LIGHT = [-0.42, -0.5, 0.757];

function draw(progress: number) {
  const u = clamp(progress) * 5;
  const step = Math.min(4, Math.floor(u));
  const f = u - step;
  // Fold, press flat, hold.
  const e = ease(clamp(f / 0.82));
  const press = Math.sin(Math.PI * clamp((f - 0.82) / 0.18));
  const [zoom, centre] = [0, 1].map((i) => mix(FRAME[step][i], FRAME[step + 1][i], e));
  const project = (x: number, y: number, lift: number) => {
    const k = (zoom * 900) / (900 - lift);
    return [x * k * (1 + 0.012 * press), (y - centre - lift * 0.42) * k * (1 - 0.024 * press)];
  };
  const text = (p: number[]) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`;

  const facets = FACETS.map((facet, index) => {
    // At the brim step the front folds first, then the back folds away behind.
    const t = step === 2 ? ease(clamp((f - (facet.front ? 0 : 0.3)) / 0.55)) : e;
    const away = step === 2 && !facet.front ? -1 : 1;
    const rigid = step < 3 ? 0.5 : 0.08;
    const points = facet.names.map((name) => {
      const [ax, ay, az = 0] = facet.poses[step][name];
      const [bx, by, bz = 0] = facet.poses[step + 1][name];
      // A straight line in x,y plus a half sine in depth is a flap turning over its crease.
      const lift = Math.sin(Math.PI * t) * Math.hypot(bx - ax, by - ay) * rigid * away;
      const x = mix(ax, bx, t);
      const y = mix(ay, by, t);
      const [px, py] = (step === 3 && PINCH[name]) || [0, 0];
      const swing = Math.sin(Math.PI * t);
      const sx = x - Math.sign(ax) * px * swing;
      const sy = y + py * swing;
      return { screen: project(sx, sy, lift), world: [sx, sy, mix(az, bz, t) + lift] };
    });

    const normal = [0, 0, 0];
    points.forEach(({ world: a }, i) => {
      const b = points[(i + 1) % points.length].world;
      normal[0] += (a[1] - b[1]) * (a[2] + b[2]);
      normal[1] += (a[2] - b[2]) * (a[0] + b[0]);
      normal[2] += (a[0] - b[0]) * (a[1] + b[1]);
    });
    const length = Math.hypot(...normal) || 1;
    const facing = normal[2] < 0 ? -1 : 1;
    const lit = (facing * (normal[0] * LIGHT[0] + normal[1] * LIGHT[1] + normal[2] * LIGHT[2])) / length;
    const shade = length < 2 ? 0 : (LIGHT[2] - lit) * 40 + (facet.kind === "brim" && u > 2 ? 4 : 0);

    const screen = points.map((p) => p.screen);
    return {
      rank: mix(facet.rank[step], facet.rank[step + 1], t),
      points: screen.map(text).join(" "),
      fill:
        shade >= 0
          ? `color-mix(in srgb, var(--ink) ${Math.min(28, shade).toFixed(1)}%, var(--receipt))`
          : `color-mix(in srgb, white ${Math.min(100, -shade * 6).toFixed(1)}%, var(--receipt))`,
      ink: facet.edges
        .filter(([, , from]) => u >= from)
        .map(([a, b]) => `M${text(screen[a])}L${text(screen[b])}`)
        .join(""),
      print: PRINT[index]
        .map((segment) => "M" + segment.map((weights) => text([0, 1].map((axis) => weights.reduce((sum, w, i) => sum + w * screen[i][axis], 0)))).join("L"))
        .join(""),
    };
  });

  facets.sort((a, b) => a.rank - b.rank);

  const creases = CREASES.map(([at, lines]) => ({
    opacity: clamp((u - at + 0.2) / 0.18) * clamp(1 - (u - at - 0.08) / 0.3),
    d: lines.map(([x1, y1, x2, y2]) => `M${text(project(x1, y1, 0))}L${text(project(x2, y2, 0))}`).join(""),
  }));

  return { facets, creases };
}

export function PaperBoat({ progress, className }: { progress: MotionValue<number>; className?: string }) {
  const svg = useRef<SVGSVGElement>(null);
  const first = draw(progress.get());

  useMotionValueEvent(progress, "change", (value) => {
    const { facets, creases } = draw(value);
    const el = svg.current!;
    el.querySelectorAll("[data-facet]").forEach((node) => node.setAttribute("points", facets[+node.getAttribute("data-facet")!].points));
    el.querySelectorAll<SVGPolygonElement>("[data-face]").forEach((node, i) => (node.style.fill = facets[i].fill));
    el.querySelectorAll<SVGPolygonElement>("[data-face]").forEach((node, i) => (node.style.stroke = facets[i].fill));
    el.querySelectorAll("[data-ink]").forEach((node, i) => node.setAttribute("d", facets[i].ink));
    el.querySelectorAll("[data-print]").forEach((node, i) => node.setAttribute("d", facets[i].print));
    el.querySelectorAll<SVGPathElement>("[data-crease]").forEach((node, i) => {
      node.setAttribute("d", creases[i].d);
      node.style.opacity = String(creases[i].opacity);
    });
  });

  return (
    <svg ref={svg} viewBox="-210 -210 420 420" overflow="visible" className={className} role="img" aria-label="A receipt folding into a paper boat">
      {/* cream sticker edge, then the heavy ink outline, then the faces */}
      {[
        ["var(--cream)", 17],
        ["var(--ink)", 9],
      ].map(([stroke, width]) => (
        <g key={width} fill="none" stroke={stroke as string} strokeWidth={width} strokeLinejoin="round">
          {first.facets.map((facet, i) => (
            <polygon key={i} data-facet={i} points={facet.points} />
          ))}
        </g>
      ))}
      {first.facets.map((facet, i) => (
        <g key={i} strokeLinejoin="round" strokeLinecap="round">
          {/* stroked in its own colour so neighbouring faces leave no hairline gap */}
          <polygon data-face data-facet={i} points={facet.points} style={{ fill: facet.fill, stroke: facet.fill }} strokeWidth={1} />
          <path data-print d={facet.print} stroke="var(--ink)" strokeOpacity={0.24} strokeWidth={2.6} strokeDasharray="24 9 3 5 3 5 3 9 16 11" fill="none" />
          <path data-ink d={facet.ink} stroke="var(--ink)" strokeWidth={2.2} fill="none" />
        </g>
      ))}
      {first.creases.map((crease, i) => (
        <path key={i} data-crease d={crease.d} style={{ opacity: crease.opacity }} stroke="var(--ink)" strokeWidth={2.2} strokeDasharray="7 7" strokeLinecap="round" fill="none" />
      ))}
    </svg>
  );
}
