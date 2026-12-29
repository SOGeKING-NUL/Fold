"use client";

import { motion, easeInOut, useMotionValue, useScroll, useSpring, useTransform, type MotionValue } from "framer-motion";
import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { Sprite } from "@/components/art";
import { BY_CATEGORY, ITEMS, rupees } from "./items";
import { FullReceipt, ReceiptLine } from "./Receipt";

const REDUCE = "(prefers-reduced-motion: reduce)";

/** False on the server, so the first client render matches it. */
export function useStill() {
  return useSyncExternalStore(
    (change) => {
      const query = matchMedia(REDUCE);
      query.addEventListener("change", change);
      return () => query.removeEventListener("change", change);
    },
    () => matchMedia(REDUCE).matches,
    () => false,
  );
}

/** Smoothed 0..1 progress through a sticky section, pinned to 1 under reduced motion. */
export function useScene(ref: RefObject<HTMLElement | null>) {
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end end"] });
  const smooth = useSpring(scrollYProgress, { stiffness: 220, damping: 40, mass: 0.35, restDelta: 0.0002 });
  const still = useStill();
  const finished = useMotionValue(1);
  return { progress: still ? finished : smooth, still };
}

const FILL: Record<string, string> = {
  shopping: "bg-tomato",
  utilities: "bg-mustard",
  entertainment: "bg-peri",
  healthcare: "bg-leaf",
  travel: "bg-peri-lift",
  food: "bg-tomato-lift",
};

const GRAIN =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120'%3E%3Cfilter id='g'%3E%3CfeTurbulence baseFrequency='.75' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 -.7 .4'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23g)'/%3E%3C/svg%3E\")";

// The painted pieces have no sticker edge of their own, and their navy outline vanishes on night.
const PAINTED = new Set(["chai", "auto", "shoe"]);
const EDGE = ["2px 0", "-2px 0", "0 2px", "0 -2px"].map((by) => `drop-shadow(${by} 0 var(--cream))`).join(" ");

type Rect = { x: number; y: number; w: number; h: number };
type Size = { w: number; h: number; rw: number; rh: number; bands: { y: number; h: number }[] };

/** Where every item's slab, sprite and label land. Columns on wide screens, rows on phones. */
function chart({ w, h }: Size) {
  const rows = w < 640;
  const n = BY_CATEGORY.length;
  const pitch = rows ? (h * 0.6) / n : Math.min(176, w / 7);
  const bar = rows ? 24 : pitch * 0.62;
  const longest = rows ? w - 112 : Math.min(h * 0.34, h * 0.77 - Math.max(112, h * 0.14) - 250);
  const base = h * 0.77;
  const slabs: Rect[] = [];
  const groups = BY_CATEGORY.map(([category, amount], i) => {
    const length = longest * Math.sqrt(amount / BY_CATEGORY[0][1]);
    const x = rows ? 20 : w / 2 + (i - n / 2) * pitch + (pitch - bar) / 2;
    const y = rows ? h * 0.34 + i * pitch + 26 : base;
    let used = 0;
    ITEMS.forEach((item, k) => {
      if (item.category !== category) return;
      const part = (length * item.amount) / amount;
      slabs[k] = rows ? { x: x + used, y, w: part, h: bar } : { x, y: y - used - part, w: bar, h: part };
      used += part;
    });
    return { category, amount, x, y, length, ids: ITEMS.filter((item) => item.category === category).map((item) => item.id) };
  });
  return { rows, bar, base, slabs, groups };
}

const TEETH = 24;
/** The same zigzag cuts the bottom of one strip and the top of the next, so joined strips fit exactly. */
function tear(depth: number, first: boolean, last: boolean, x: number, y: number, w: number, h: number) {
  const top: string[] = [];
  const bottom: string[] = [];
  for (let i = 0; i <= TEETH; i++) {
    const px = `${x + (i / TEETH) * w}px`;
    top.push(`${px} ${y + (first ? 0 : (i % 2) * depth)}px`);
    bottom.unshift(`${px} ${y + h - (last ? 0 : (1 - (i % 2)) * depth)}px`);
  }
  return `polygon(${top.concat(bottom).join(",")})`;
}

function Strip({ index, size, progress }: { index: number; size: Size; progress: MotionValue<number> }) {
  const item = index - 1;
  const isItem = item >= 0 && item < ITEMS.length;
  const last = index === size.bands.length - 1;
  const band = size.bands[index];
  const { rows, slabs } = chart(size);
  const slab = isItem ? slabs[item] : null;

  const home = { x: (size.w - size.rw) / 2, y: (size.h - size.rh) / 2 + band.y };
  const side = index % 2 ? 1 : -1;
  const spread = index - (size.bands.length - 1) / 2;
  const apart = { x: home.x + side * 9, y: home.y + spread * 11 };
  const fan = {
    x: home.x + side * size.w * (rows ? 0.1 : 0.17) * (1 + (index % 3) * 0.3),
    y: home.y + spread * (rows ? 23 : 26) + (rows ? 34 : 0) + (index % 3) * 24,
  };
  // Header flies off the top. The total drops under the chart on wide screens.
  const end = slab
    ? slab
    : last
      ? { x: home.x, y: rows ? size.h + 40 : size.h * 0.855 }
      : { x: home.x + size.w * 0.12, y: -band.h - 80 };

  const late = isItem ? item * 0.022 : 0;
  const stops = [0.06, 0.2, 0.36 + late * 0.5, 0.56 + late];
  const ease = { ease: easeInOut };
  const x = useTransform(progress, stops, [home.x, apart.x, fan.x, end.x], ease);
  const y = useTransform(progress, stops, [home.y, apart.y, fan.y, end.y], ease);
  const rotate = useTransform(progress, [...stops, 0.6 + late], [0, side * 2.5, side * (14 + (index % 3) * 8), slab ? -side * 3 : 0, 0], ease);
  const morph = [0.36 + late * 0.5, 0.56 + late];
  const width = useTransform(progress, morph, [size.rw, slab ? slab.w : size.rw], ease);
  const height = useTransform(progress, morph, [band.h, slab ? slab.h : band.h], ease);
  // One fixed box that holds both shapes: the strip turns into a slab by clipping alone, with no relayout.
  const boxW = Math.max(size.rw, slab?.w ?? 0);
  const boxH = Math.max(band.h, slab?.h ?? 0);
  // x and y are the top-left of the visible shape; the box shares its centre.
  const boxX = useTransform(() => x.get() + (width.get() - boxW) / 2);
  const boxY = useTransform(() => y.get() + (height.get() - boxH) / 2);
  const clipPath = useTransform(() => {
    const v = progress.get();
    const w = width.get();
    const h = height.get();
    const open = Math.min(1, Math.max(0, (v - 0.06) / 0.08));
    const flat = slab ? 1 - Math.min(1, Math.max(0, (v - morph[0]) / 0.14)) : 1;
    return tear(6 * open * flat, index === 0, last, (boxW - w) / 2, (boxH - h) / 2, w, h);
  });
  // The colour sits 3px inside, leaving a cream sticker edge.
  const inside = useTransform(() => `inset(${(boxH - height.get()) / 2 + 3}px ${(boxW - width.get()) / 2 + 3}px)`);
  const printY = useTransform(() => (boxH - height.get()) / 2 - band.y);
  const print = useTransform(progress, [morph[0], morph[0] + 0.09], [1, slab ? 0 : 1]);
  const paint = useTransform(progress, [morph[0] + 0.05, morph[1] - 0.04], [0, 1]);
  const opacity = useTransform(progress, index === 0 ? [0.14, 0.24] : [0.3, 0.42], [1, slab || (last && !rows) ? 1 : 0]);

  return (
    <motion.div className="absolute left-0 top-0" style={{ x: boxX, y: boxY, rotate, width: boxW, height: boxH, clipPath, opacity, zIndex: isItem ? 2 : 1 }}>
      {slab && (
        <div className="absolute inset-0 bg-receipt">
          <motion.div className={`absolute inset-0 ${FILL[ITEMS[item].category]}`} style={{ clipPath: inside, opacity: paint, backgroundImage: GRAIN }} />
        </div>
      )}
      <motion.div className="absolute top-0" style={{ left: (boxW - size.rw) / 2, y: printY, opacity: print }}>
        <FullReceipt />
      </motion.div>
    </motion.div>
  );
}

/** Sprite, amount and name for one category, arriving once its slab has landed. */
function Tag({ group, order, size, progress }: { group: ReturnType<typeof chart>["groups"][number]; order: number; size: Size; progress: MotionValue<number> }) {
  const { rows, bar, base } = chart(size);
  const from = 0.64 + order * 0.018;
  const opacity = useTransform(progress, [from, from + 0.07], [0, 1]);
  const drop = useTransform(progress, [from, from + 0.06, from + 0.09], [-42, 4, 0]);
  const name = group.category[0].toUpperCase() + group.category.slice(1);
  const two = group.ids.length > 1;
  const art = rows ? (two ? 36 : 46) : Math.min(two ? 62 : 96, bar * (two ? 0.62 : 1.05));

  const sprites = (
    <motion.div className="flex items-end justify-center" style={{ y: drop }}>
      {group.ids.map((id) => (
        <Sprite key={id} name={id} style={{ width: art, height: art, filter: PAINTED.has(id) ? EDGE : undefined }} />
      ))}
    </motion.div>
  );

  if (rows)
    return (
      <motion.div style={{ opacity }}>
        <p className="absolute flex items-baseline gap-2 text-[15px]" style={{ left: group.x, top: group.y - 26 }}>
          <span className="font-bold">{name}</span>
          <span className="tnum font-mono text-[14px]">{rupees(group.amount)}</span>
        </p>
        <div className="absolute flex items-center" style={{ left: group.x + group.length + 6, top: group.y + bar / 2 - art / 2 }}>
          {sprites}
        </div>
      </motion.div>
    );

  return (
    <motion.div style={{ opacity }}>
      <div className="absolute flex flex-col items-center gap-1" style={{ left: group.x - 40, width: bar + 80, bottom: size.h - base + group.length + 2 }}>
        <span className="tnum font-mono text-[17px] font-bold">{rupees(group.amount)}</span>
        {sprites}
      </div>
      <p className="absolute text-center text-[16px] font-semibold" style={{ left: group.x - 40, width: bar + 80, top: base + 12 }}>
        {name}
      </p>
    </motion.div>
  );
}

const TITLE = "Then it sorts itself out.";
const LINE = "Ten categories, picked for you. Wrong one? Change it in a tap.";

export function SortScene() {
  const section = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLDivElement>(null);
  const { progress, still } = useScene(section);
  // A few pixels early, because the print scene above hides just short of its own end.
  const { scrollYProgress: arrived } = useScroll({ target: section, offset: ["start 4px", "start start"] });
  const [size, setSize] = useState<Size | null>(null);

  useEffect(() => {
    const measure = () => {
      const receipt = probe.current!.firstElementChild as HTMLElement;
      const top = receipt.getBoundingClientRect().top;
      const rows = [...receipt.querySelectorAll("[data-row]")].map((row) => ({
        y: row.getBoundingClientRect().top - top,
        h: row.getBoundingClientRect().height,
      }));
      const end = rows[rows.length - 1].y + rows[rows.length - 1].h;
      setSize({
        w: stage.current!.clientWidth,
        h: stage.current!.clientHeight,
        rw: receipt.offsetWidth,
        rh: receipt.offsetHeight,
        bands: [{ y: 0, h: rows[0].y }, ...rows, { y: end, h: receipt.offsetHeight - end }],
      });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(stage.current!);
    observer.observe(probe.current!.firstElementChild!);
    return () => observer.disconnect();
  }, []);

  const visibility = useTransform(() => (still || arrived.get() > 0 ? "visible" : "hidden"));
  const whole = useTransform(progress, (v) => (v < 0.06 ? 1 : 0));
  const torn = useTransform(progress, (v) => (v < 0.06 ? 0 : 1));
  const heading = useTransform(progress, [0.42, 0.5], [0, 1]);
  const rise = useTransform(progress, [0.42, 0.5], [24, 0]);
  const axis = useTransform(progress, [0.5, 0.64], [0, 1]);
  const layout = size && chart(size);

  return (
    <section id="sort" ref={section} className="relative text-tone-fg motion-safe:-mt-[100svh] motion-safe:h-[320svh]">
      {/* The animated heading is hidden until scrolled to, so screen readers get this copy. */}
      <div className="sr-only">
        <h2>{TITLE}</h2>
        <p>{LINE}</p>
      </div>
      <motion.div ref={stage} className="relative h-svh min-h-[560px] overflow-hidden [--sticker:var(--cream)] motion-safe:sticky motion-safe:top-0" style={{ visibility }}>
        <motion.div aria-hidden className="relative z-10 mx-auto max-w-3xl px-5 pt-[max(112px,14svh)] text-center" style={{ opacity: heading, y: rise }}>
          <h2 className="display text-[clamp(2.1rem,5.4vw,4.2rem)]">{TITLE}</h2>
          <p className="mx-auto mt-3 max-w-xl text-[clamp(1rem,1.4vw,1.2rem)]">{LINE}</p>
        </motion.div>

        {/* measuring copy, and the first frame: the finished receipt exactly as the print scene left it */}
        <div ref={probe} aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center">
          <motion.div style={{ opacity: whole }}>
            <FullReceipt row={(item) => <div key={item.id} data-row><ReceiptLine item={item} /></div>} />
          </motion.div>
        </div>

        {size && layout && (
          <>
            <motion.div aria-hidden className="pointer-events-none absolute inset-0" style={{ opacity: torn }}>
              {size.bands.map((_, i) => (
                <Strip key={`${i}-${size.w}-${size.h}-${size.rh}`} index={i} size={size} progress={progress} />
              ))}
            </motion.div>
            {!layout.rows && (
              <motion.div
                aria-hidden
                className="absolute h-[3px] rounded-full bg-current"
                style={{ left: layout.groups[0].x - 24, width: layout.groups[layout.groups.length - 1].x - layout.groups[0].x + layout.bar + 48, top: layout.base + 2, scaleX: axis }}
              />
            )}
            {layout.groups.map((group, i) => (
              <Tag key={`${group.category}-${size.w}-${size.h}`} group={group} order={i} size={size} progress={progress} />
            ))}
          </>
        )}
      </motion.div>
    </section>
  );
}
