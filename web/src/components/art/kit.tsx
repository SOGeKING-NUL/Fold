import type { SVGProps } from "react";

export type P = SVGProps<SVGSVGElement>;

export const INK = "var(--ink)";
export const MUSTARD = "var(--mustard)";
export const TOMATO = "var(--tomato)";
export const LEAF = "var(--leaf)";
export const PERI = "var(--peri)";
export const CREAM = "var(--cream)";
export const WHITE = "var(--receipt)";
export const shade = (color: string, pct = 18) => `color-mix(in oklab, ${color}, ${INK} ${pct}%)`;
/** Warm darks: mixing mustard with ink goes olive, mixing it with tomato stays fried. */
export const AMBER = `color-mix(in oklab, ${MUSTARD}, ${TOMATO} 34%)`;
export const tint = (color: string, pct = 45) => `color-mix(in oklab, ${color}, ${WHITE} ${pct}%)`;

export function Svg({ children, viewBox = "0 0 400 400", ...props }: P) {
  return (
    <svg viewBox={viewBox} fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden {...props}>
      {children}
    </svg>
  );
}

/** Cream sticker edge behind an object. Invisible until a parent sets --sticker (use it on night). */
export const Sticker = ({ d, ...props }: SVGProps<SVGPathElement>) => (
  <path d={d} fill="var(--sticker, transparent)" stroke="var(--sticker, transparent)" strokeWidth={26} {...props} />
);

/** Gouache shape: flat fill, grain, and an outline gone over twice so its weight varies. */
export function Shape({ d, fill = "none", w = 6.5 }: { d: string; fill?: string; w?: number }) {
  return (
    <>
      <path d={d} fill={fill} stroke={INK} strokeWidth={w} />
      {fill !== "none" && <path d={d} fill="url(#fold-grain) none" />}
      <path d={d} stroke={INK} strokeWidth={w * 0.45} transform="translate(1.7 1.3)" />
    </>
  );
}

/** Loose brush patch of a second tone, no outline. */
export const Patch = ({ d, fill }: { d: string; fill: string }) => <path d={d} fill={fill} />;

export const Line = ({ d, w = 4, color = INK }: { d: string; w?: number; color?: string }) => (
  <path d={d} stroke={color} strokeWidth={w} />
);

/** Dry-brush drag marks: a few faint strokes that break up a flat fill. */
export const Brush = ({ d, color = WHITE, w = 5 }: { d: string; color?: string; w?: number }) => (
  <path d={d} stroke={color} strokeWidth={w} strokeOpacity={0.4} strokeDasharray="34 5 12 4" />
);

export const Shine = ({ d, w = 6 }: { d: string; w?: number }) => <Line d={d} w={w} color={WHITE} />;

const SPECKS = Array.from({ length: 64 }, (_, i) => ({
  x: (i * 37 + ((i * i) % 11) * 5) % 90,
  y: (i * 53 + ((i * i) % 7) * 9) % 90,
  light: i % 3 !== 0,
  len: 1 + (i % 4),
}));

/** Grain used by every shape. Render once per page. A pattern, not a filter, so moving art stays cheap. */
export const ArtDefs = () => (
  <svg width="0" height="0" aria-hidden style={{ position: "absolute" }}>
    <defs>
      <pattern id="fold-grain" width="90" height="90" patternUnits="userSpaceOnUse">
        {SPECKS.map((s, i) => (
          <path
            key={i}
            d={`M${s.x} ${s.y}l${s.len} ${-s.len * 0.7}`}
            stroke={s.light ? WHITE : INK}
            strokeOpacity={s.light ? 0.38 : 0.2}
            strokeWidth={s.light ? 2 : 1.6}
            strokeLinecap="round"
          />
        ))}
      </pattern>
    </defs>
  </svg>
);
