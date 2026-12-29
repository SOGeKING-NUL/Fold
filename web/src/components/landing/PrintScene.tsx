"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from "react";
import { motion, useMotionValue, useScroll, useSpring, useTransform, useVelocity, type MotionValue } from "framer-motion";
import { Mic, Phone, Sprite } from "@/components/art";
import { ITEMS, TOTAL, rupees, type ItemId } from "./items";
import { FullReceipt, HEADER_H, PAD, RECEIPT_H, ReceiptLine, ROW_H, TOTAL_H, rowY, tornBottom } from "./Receipt";

// Scroll positions (0 to 1 through #print) where each item hits the paper, and how long its hop takes.
const LAND = [0.19, 0.39, 0.6, 0.685, 0.72, 0.755, 0.79];
const HOP = [0.08, 0.08, 0.08, 0.05, 0.05, 0.05, 0.05];

/** Where each object rests in the hero: centre as a fraction of the stage, size in design px, tilt, pointer depth. */
type Home = [x: number, y: number, size: number, tilt: number, depth: number];
const WIDE: Record<ItemId, Home> = {
  chai: [0.635, 0.66, 300, -8, 18],
  auto: [0.845, 0.54, 390, 4, 26],
  shoe: [0.79, 0.835, 270, -10, 36],
  ticket: [0.527, 0.515, 140, 14, 12],
  bulb: [0.945, 0.175, 130, 12, 10],
  medicine: [0.515, 0.87, 135, -16, 20],
  samosa: [0.945, 0.83, 150, 10, 42],
};
const NARROW: Record<ItemId, Home> = {
  chai: [0.2, 0.555, 140, -8, 0],
  auto: [0.73, 0.535, 196, 4, 0],
  shoe: [0.475, 0.63, 128, -10, 0],
  ticket: [0.875, 0.335, 74, 14, 0],
  bulb: [0.76, 0.275, 66, 12, 0],
  medicine: [0.09, 0.465, 60, -16, 0],
  samosa: [0.45, 0.488, 74, 10, 0],
};

type Geo = ReturnType<typeof geometry>;
function geometry(w: number, h: number) {
  const wide = w >= 1024;
  const slotY = wide ? 132 : Math.min(348, h * 0.42);
  return {
    w,
    h,
    wide,
    slotY,
    rw: Math.min(340, w * 0.78),
    // The receipt shrinks while it prints on short screens so the waiting queue stays clear of it.
    s: Math.min(1, (h - slotY - (wide ? 132 : 58)) / RECEIPT_H),
    queueY: h - (wide ? 66 : 28),
    queueSize: wide ? 104 : 46,
    queueStep: wide ? 124 : Math.min(72, w / 7.4),
    unit: wide ? Math.min(w / 1440, h / 900) : Math.min(w / 390, h / 844),
  };
}

const clamp = (t: number) => Math.min(1, Math.max(0, t));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const inOut = (t: number) => t * t * (3 - 2 * t);
const out = (t: number) => 1 - (1 - t) ** 3;
const overshoot = (t: number) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;
const bump = (p: number, from: number, length: number) => Math.sin(Math.PI * clamp((p - from) / length));

function useMedia(query: string) {
  return useSyncExternalStore(
    (change) => {
      const list = matchMedia(query);
      list.addEventListener("change", change);
      return () => list.removeEventListener("change", change);
    },
    () => matchMedia(query).matches,
    () => false
  );
}

function useGeo(ref: RefObject<HTMLDivElement | null>) {
  const [geo, setGeo] = useState<Geo | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const watch = new ResizeObserver(() => setGeo(geometry(el.clientWidth, el.clientHeight)));
    watch.observe(el);
    return () => watch.disconnect();
  }, [ref]);
  return geo;
}

/** Pointer position across the window, -1 to 1, for the parallax drift. */
function usePointer(enabled: boolean) {
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  useEffect(() => {
    if (!enabled) return;
    const move = (e: PointerEvent) => {
      x.set((e.clientX / innerWidth) * 2 - 1);
      y.set((e.clientY / innerHeight) * 2 - 1);
    };
    addEventListener("pointermove", move);
    return () => removeEventListener("pointermove", move);
  }, [enabled, x, y]);
  return { x: useSpring(x, { stiffness: 60, damping: 18 }), y: useSpring(y, { stiffness: 60, damping: 18 }) };
}

type ThingProps = {
  i: number;
  geo: Geo;
  g: MotionValue<number>;
  p: MotionValue<number>;
  still?: boolean;
  /** Drag in any direction. Off wherever a finger might need to scroll. */
  free: boolean;
  pointer: ReturnType<typeof usePointer>;
  onGrab?: () => void;
};

/**
 * One object, from the hero to the paper. g gathers it into the queue as the hero scrolls away,
 * p hops it onto its row and squashes it flat. The inner layers belong to the visitor: drift, drag, drop-in.
 */
function Thing({ i, geo, g, p, still, free, pointer, onGrab }: ThingProps) {
  const item = ITEMS[i];
  const [hx, hy, designSize, tilt, depth] = (geo.wide ? WIDE : NARROW)[item.id];
  const size = designSize * geo.unit;
  const land = LAND[i];

  const transform = useTransform([g, p], ([gv, pv]: number[]) => {
    // Fast off the mark, so the objects are below the hero copy before it scrolls up to them.
    const k = out(clamp(gv * (geo.wide ? 1.4 : 2.2)));
    const queueScale = geo.queueSize / size;
    const queueX = geo.w / 2 + (i - 3) * geo.queueStep;
    let x = lerp(hx * geo.w, queueX, k);
    let y = lerp(hy * geo.h, geo.queueY, k);
    let scale = lerp(1, queueScale, k);
    let turn = lerp(tilt, i % 2 ? 5 : -5, k);

    const t = clamp((pv - (land - HOP[i])) / HOP[i]);
    if (t > 0) {
      const tx = geo.w / 2 - (geo.rw / 2 - 74) * geo.s;
      const ty = geo.slotY + rowY(i) * geo.s;
      // A parabola: up past the row, then down onto it.
      const apex = ty - (geo.wide ? 300 : 190);
      x = lerp(queueX, tx, out(t));
      y = (1 - t) ** 2 * geo.queueY + 2 * (1 - t) * t * apex + t * t * ty;
      scale = lerp(queueScale, ((geo.wide ? 108 : 78) * geo.s) / size, out(t));
      turn = lerp(turn, 0, t) + Math.sin(Math.PI * t) * (i % 2 ? -34 : 34);
    }

    const squash = clamp((pv - land) / 0.016);
    const sx = scale * (1 + squash * 1.3);
    const sy = scale * (1 - squash * 0.94);
    // Squash towards the paper, not towards the middle of the object.
    y += (size * scale * squash) / 3;
    return `translate3d(${x - size / 2}px, ${y - size / 2}px, 0) rotate(${turn}deg) scale(${sx}, ${sy})`;
  });
  const opacity = useTransform(p, (v) => 1 - clamp((v - land - 0.006) / 0.014));
  const visibility = useTransform(opacity, (v) => (v > 0 ? "visible" : "hidden"));
  const grabbable = useTransform(g, (v) => (v < 0.12 ? "auto" : "none"));

  const driftX = useTransform([pointer.x, g], ([m, gv]: number[]) => -m * depth * (1 - clamp(gv * 3)));
  const driftY = useTransform([pointer.y, g], ([m, gv]: number[]) => -m * depth * (1 - clamp(gv * 3)));

  const dragX = useMotionValue(0);
  const dragY = useMotionValue(0);
  const swing = useSpring(useTransform(useVelocity(dragX), [-1800, 1800], [-15, 15]), { stiffness: 260, damping: 14 });

  return (
    <motion.div className="absolute left-0 top-0 will-change-transform" style={{ width: size, height: size, transform, opacity, visibility }}>
      <motion.div className="size-full" style={{ x: driftX, y: driftY }}>
        <motion.div
          className={`size-full ${still ? "" : "cursor-grab active:cursor-grabbing"}`}
          style={{ x: dragX, y: dragY, rotate: swing, pointerEvents: still ? "none" : grabbable }}
          // With a touch screen it drags sideways only, so a swipe up over an object still scrolls the page.
          drag={still ? false : free ? true : "x"}
          dragSnapToOrigin
          dragTransition={{ bounceStiffness: 190, bounceDamping: 13 }}
          onDragStart={onGrab}
          whileTap={still ? undefined : { scale: 0.96 }}
        >
          <motion.div
            className="size-full"
            initial={still ? false : { y: -geo.h }}
            animate={{ y: 0 }}
            transition={{ type: "spring", stiffness: 150, damping: 16, delay: 0.1 + [1, 3, 5, 2, 0, 6, 4].indexOf(i) * 0.08 }}
          >
            <Sprite name={item.id} className="pointer-events-none size-full select-none" />
          </motion.div>
        </motion.div>
      </motion.div>
    </motion.div>
  );
}

function Wave({ p, i }: { p: MotionValue<number>; i: number }) {
  const scaleY = useTransform(p, (v) => 0.2 + 0.8 * Math.abs(Math.sin(i * 1.9 + v * 140) * Math.cos(i * 0.6 + v * 45)));
  return <motion.span className="h-7 w-1 shrink-0 rounded-full bg-cream xl:h-9" style={{ scaleY }} />;
}

function Voice({ p }: { p: MotionValue<number> }) {
  return (
    <div className="flex items-end gap-2 lg:flex-col-reverse lg:items-center lg:gap-5">
      <Mic className="size-16 shrink-0 lg:size-32 xl:size-36" />
      <div className="rounded-3xl rounded-bl-md bg-ink px-4 py-3 text-cream lg:rounded-b-3xl xl:px-6 xl:py-5">
        <div aria-hidden className="flex items-center gap-[3px] lg:gap-0.5 xl:gap-1">
          {Array.from({ length: 30 }, (_, i) => (
            <Wave key={i} p={p} i={i} />
          ))}
        </div>
        <p className="mt-1 text-base font-semibold lg:mt-3 lg:text-lg xl:text-2xl">
          “<span className="text-mustard">bees</span> rupay ka chai piya”
        </p>
      </div>
    </div>
  );
}

function Snap({ p }: { p: MotionValue<number> }) {
  const flash = useTransform(p, (v) => 0.75 * bump(v, 0.285, 0.03));
  const scan = useTransform(p, (v) => `translateY(${clamp((v - 0.3) / 0.06) * 100}%)`);
  const beam = useTransform(p, (v) => (v > 0.3 && v < 0.36 ? 1 : 0));
  return (
    <div aria-hidden className="relative aspect-square w-[108px] lg:w-full lg:max-w-[380px]">
      <Phone className="size-full" />
      <motion.div className="absolute inset-x-[20%] bottom-[16%] top-[14%]" style={{ transform: scan, opacity: beam }}>
        <span className="block h-1 rounded-full bg-mustard lg:h-2" />
      </motion.div>
      <motion.div className="absolute inset-x-[23%] inset-y-[10%] rotate-6 rounded-[12%] bg-receipt" style={{ opacity: flash }} />
    </div>
  );
}

const TYPED = "joote 2499 gpay se";
function Type({ p }: { p: MotionValue<number> }) {
  const text = useTransform(p, (v) => TYPED.slice(0, Math.round(clamp((v - 0.465) / 0.075) * TYPED.length)));
  const sent = useTransform(p, (v) => 1 - bump(v, 0.543, 0.02) * 0.18);
  return (
    <div className="flex w-full max-w-sm items-center gap-3 rounded-full border-[3px] border-ink bg-receipt py-2 pl-4 pr-2 font-mono text-base text-ink xl:pl-5 xl:text-xl">
      <p className="flex-1 whitespace-pre">
        <span className="sr-only">{TYPED}</span>
        <span aria-hidden>
          <motion.span>{text}</motion.span>
          <span className="ml-0.5 inline-block h-[1.1em] w-0.5 translate-y-1 animate-pulse bg-ink" />
        </span>
      </p>
      <motion.span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-ink text-cream" style={{ scale: sent }}>
        ↑
      </motion.span>
    </div>
  );
}

const BEATS = [
  {
    title: "Say it.",
    text: "Hindi, English, or the mix you actually speak. Fold hears bees and writes 20.",
    Widget: Voice,
    from: -1,
    to: 0.225,
  },
  { title: "Snap it.", text: "A UPI screenshot or a crumpled bill. Fold reads the amount and how you paid.", Widget: Snap, from: 0.255, to: 0.425 },
  { title: "Type it.", text: "One line is enough. No form, no dropdowns.", Widget: Type, from: 0.455, to: 0.625 },
  { title: "Sab kuch.", text: "Movie, bijli, dawai, samosa. Say them as they happen and the list writes itself.", Widget: null, from: 0.655, to: 0.87 },
];

function Copy({ title, text }: { title: string; text: string }) {
  return (
    <>
      <h2 className="display text-[2.75rem] lg:text-[clamp(3.5rem,6.4vw,6.5rem)]">{title}</h2>
      <p className="mt-2 max-w-sm text-base leading-snug lg:mt-5 lg:text-xl lg:leading-normal">{text}</p>
    </>
  );
}

function Beat({ beat, geo, g, p }: { beat: (typeof BEATS)[number]; geo: Geo; g: MotionValue<number>; p: MotionValue<number> }) {
  const { from, to, Widget } = beat;
  const opacity = useTransform([g, p], ([gv, v]: number[]) =>
    Math.min(clamp((gv - 0.8) / 0.2), clamp((v - from) / 0.015 + 1), clamp((to - v) / 0.015 + 1))
  );
  const y = useTransform([opacity, p], ([o, v]: number[]) => (1 - o) * (v > to ? -24 : 24));
  const visibility = useTransform(opacity, (v) => (v > 0 ? "visible" : "hidden"));
  // Each side column stops short of the receipt.
  const column = geo.wide ? { width: (geo.w - geo.rw) / 2 - geo.w * 0.05 - 48 } : undefined;
  return (
    <motion.div
      // Read from the copy after the hero instead: these are hidden until scrolled to.
      aria-hidden
      className="absolute inset-x-5 top-[104px] lg:inset-x-[5vw] lg:bottom-0 lg:top-16 lg:flex lg:items-center lg:justify-between"
      style={{ opacity, y, visibility }}
    >
      <div style={column}>
        <Copy title={beat.title} text={beat.text} />
      </div>
      {Widget && (
        <div className="mt-3 flex lg:mt-0 lg:justify-center" style={column}>
          <Widget p={p} />
        </div>
      )}
    </motion.div>
  );
}

function PrintedRow({ p, i }: { p: MotionValue<number>; i: number }) {
  const clipPath = useTransform(p, (v) => `inset(0 ${(1 - out(clamp((v - LAND[i] - 0.004) / 0.024))) * 100}% 0 0)`);
  const flash = useTransform(p, (v) => bump(v, LAND[i] - 0.002, 0.05));
  return (
    <>
      <motion.span aria-hidden className="absolute -inset-x-2 inset-y-1 rounded bg-mustard/45" style={{ opacity: flash }} />
      <motion.div className="relative" style={{ clipPath }}>
        <ReceiptLine item={ITEMS[i]} />
      </motion.div>
    </>
  );
}

/** The slot, and the strip of paper that lengthens out of it one row at a time. */
function Printer({ geo, g, p }: { geo: Geo; g: MotionValue<number>; p: MotionValue<number> }) {
  // How much paper is out: the header during the hero scroll, then a row per landing, then the total.
  const length = useTransform([g, p], ([gv, v]: number[]) => {
    let fed = (PAD + HEADER_H) * inOut(clamp((gv - 0.7) / 0.3));
    LAND.forEach((land, i) => {
      fed += ROW_H * overshoot(clamp((v - (land - HOP[i] * 0.7)) / (HOP[i] * 0.5)));
    });
    return fed + TOTAL_H * overshoot(clamp((v - 0.812) / 0.03));
  });
  const place = useTransform(p, (v) => {
    const tear = inOut(clamp((v - 0.89) / 0.065));
    const jolt = LAND.reduce((sum, land) => sum + 7 * bump(v, land, 0.018), 0);
    const y = lerp(geo.slotY, (geo.h - RECEIPT_H) / 2, tear) + jolt;
    return `translate3d(0, ${y}px, 0) scale(${lerp(geo.s, 1, tear)})`;
  });
  const up = useTransform(length, (v) => `translateY(${v - RECEIPT_H}px)`);
  const down = useTransform(length, (v) => `translateY(${RECEIPT_H - v}px)`);
  const edge = useTransform(length, (v) => `translateY(${v - 1}px)`);
  // A box shadow that stretches with the paper. A drop-shadow filter would repaint on every scroll frame.
  const shade = useTransform(length, (v) => `scaleY(${(v + PAD / 2) / RECEIPT_H})`);
  const paper = useTransform(g, (v) => (v > 0.69 ? 1 : 0));
  const slot = useTransform([g, p], ([gv, v]: number[]) => out(clamp((gv - 0.66) / 0.16)) * (1 - inOut(clamp((v - 0.885) / 0.035))));
  const total = useTransform(p, (v) => rupees(Math.round(TOTAL * out(clamp((v - 0.825) / 0.055)))));

  return (
    <>
      <motion.div
        className="absolute left-0 top-0 origin-top will-change-transform"
        style={{ left: (geo.w - geo.rw) / 2, width: geo.rw, height: RECEIPT_H, opacity: paper, transform: place }}
      >
        <motion.div
          className="absolute inset-x-1 top-2 origin-top shadow-[0_14px_34px_color-mix(in_srgb,var(--ink)_20%,transparent)]"
          style={{ height: RECEIPT_H - 16, transform: shade }}
        />
        <motion.div className="absolute inset-x-0 top-0 overflow-hidden" style={{ height: RECEIPT_H, transform: up }}>
          <motion.div style={{ transform: down }}>
            <FullReceipt row={(_, i) => <PrintedRow p={p} i={i} />} total={<motion.span>{total}</motion.span>} />
          </motion.div>
        </motion.div>
        <motion.div
          className="absolute inset-x-0 top-0 bg-receipt"
          style={{ height: PAD + 1, transform: edge, mask: tornBottom, WebkitMask: tornBottom }}
        />
      </motion.div>
      <motion.div
        aria-hidden
        className="absolute h-6 rounded-full bg-night"
        style={{ left: (geo.w - geo.rw * geo.s) / 2 - 26, width: geo.rw * geo.s + 52, top: geo.slotY - 20, scaleX: slot }}
      >
        <span className="absolute inset-x-5 bottom-1 h-1.5 rounded-full bg-night-line" />
      </motion.div>
    </>
  );
}

function Hint({ geo, g, gone }: { geo: Geo; g: MotionValue<number>; gone: boolean }) {
  const opacity = useTransform(g, (v) => 1 - clamp(v * 6));
  return (
    <motion.div className="absolute" style={{ left: geo.wide ? "53%" : "56%", top: geo.wide ? "43%" : "65%", opacity }}>
      <motion.p
        aria-hidden
        className="flex -rotate-6 flex-col-reverse text-base italic lg:flex-col lg:text-xl"
        style={{ fontStretch: "80%" }}
        initial={{ opacity: 0 }}
        animate={{ opacity: gone ? 0 : 1 }}
        transition={{ delay: gone ? 0 : 1.4, duration: 0.3 }}
      >
        go on, throw something
        <svg viewBox="0 0 60 36" className="ml-auto mr-1 h-5 w-9 -scale-y-100 lg:h-9 lg:w-14 lg:scale-y-100" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round">
          <path d="M4 6C24 4 44 10 52 28M40 24L52 30L55 17" />
        </svg>
      </motion.p>
    </motion.div>
  );
}

function Animated({ children }: { children: ReactNode }) {
  const hero = useRef<HTMLDivElement>(null);
  const print = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const geo = useGeo(stage);
  const fine = useMedia("(pointer: fine)");
  const pointer = usePointer(fine);
  const touch = useMedia("(any-pointer: coarse)");
  const [grabbed, setGrabbed] = useState(false);

  const { scrollYProgress: gRaw } = useScroll({ target: hero, offset: ["start start", "end start"] });
  const { scrollYProgress: pRaw } = useScroll({ target: print, offset: ["start start", "end end"] });
  // A light spring so a mouse wheel does not step the scene.
  const spring = { stiffness: 260, damping: 40, mass: 0.35, restDelta: 0.0005 };
  const g = useSpring(gRaw, spring);
  const p = useSpring(pRaw, spring);
  // SortScene takes over with the same receipt the moment this one finishes.
  const visibility = useTransform(pRaw, (v) => (v >= 0.9995 ? "hidden" : "visible"));

  return (
    <section className="relative">
      <motion.div ref={stage} className="pointer-events-none sticky top-0 z-10 h-svh overflow-hidden" style={{ visibility }}>
        {geo && (
          <>
            {BEATS.map((beat) => (
              <Beat key={beat.title} beat={beat} geo={geo} g={g} p={p} />
            ))}
            <Printer geo={geo} g={g} p={p} />
            <Hint geo={geo} g={g} gone={grabbed} />
            {ITEMS.map((item, i) => (
              <Thing key={item.id} i={i} geo={geo} g={g} p={p} free={!touch} pointer={pointer} onGrab={() => setGrabbed(true)} />
            ))}
          </>
        )}
      </motion.div>
      <div ref={hero} className="-mt-[100svh] h-svh">
        {children}
      </div>
      <div className="sr-only">
        {BEATS.map(({ title, text }) => (
          <div key={title}>
            <h2>{title}</h2>
            <p>{text}</p>
          </div>
        ))}
      </div>
      <div id="print" ref={print} className="h-[450vh]" />
    </section>
  );
}

/** Reduced motion: no sticky stage and no travel, just the finished state in reading order. */
function Still({ children }: { children: ReactNode }) {
  const stage = useRef<HTMLDivElement>(null);
  const geo = useGeo(stage);
  const zero = useMotionValue(0);
  const done = useMotionValue(0.55);
  const snapped = useMotionValue(0.4);
  const pointer = { x: zero, y: zero };
  return (
    <>
      <div className="relative">
        {children}
        <div ref={stage} aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
          {geo && ITEMS.map((item, i) => <Thing key={item.id} i={i} geo={geo} g={zero} p={zero} still free={false} pointer={pointer} />)}
        </div>
      </div>
      <section id="print" className="mx-auto grid max-w-5xl gap-16 px-5 py-24 lg:grid-cols-[1fr_auto] lg:items-center">
        <div className="space-y-16">
          {BEATS.map(({ title, text, Widget }) => (
            <div key={title}>
              <Copy title={title} text={text} />
              {Widget && (
                <div className="mt-6">
                  <Widget p={Widget === Snap ? snapped : done} />
                </div>
              )}
            </div>
          ))}
        </div>
        <div className="justify-self-center drop-shadow-xl">
          <FullReceipt />
        </div>
      </section>
    </>
  );
}

export function PrintScene({ children }: { children: ReactNode }) {
  return useMedia("(prefers-reduced-motion: reduce)") ? <Still>{children}</Still> : <Animated>{children}</Animated>;
}
