"use client";

import { motion, useMotionTemplate, useMotionValue, useInView, useSpring, useTransform } from "framer-motion";
import Link from "next/link";
import { useEffect, useRef, useState, type FocusEvent, type PointerEvent, type RefObject } from "react";
import { Waves } from "@/components/art";
import { PaperBoat } from "./PaperBoat";
import { useScene } from "./SortScene";

/** The button leans toward a nearby mouse, its label a little further. */
function Magnetic({ still, onFocus }: { still: boolean; onFocus: (event: FocusEvent<HTMLAnchorElement>) => void }) {
  const x = useSpring(useMotionValue(0), { stiffness: 260, damping: 18 });
  const y = useSpring(useMotionValue(0), { stiffness: 260, damping: 18 });
  const label = useMotionTemplate`translate(${useTransform(x, (v) => v * 0.6)}px, ${useTransform(y, (v) => v * 0.6)}px)`;

  const follow = (event: PointerEvent<HTMLDivElement>) => {
    if (still || event.pointerType !== "mouse") return;
    const box = event.currentTarget.getBoundingClientRect();
    const near = (offset: number) => Math.max(-9, Math.min(9, offset * 0.2));
    x.set(near(event.clientX - box.left - box.width / 2));
    y.set(near(event.clientY - box.top - box.height / 2));
  };
  const home = () => {
    x.set(0);
    y.set(0);
  };

  return (
    <div className="inline-block px-12 py-6" onPointerMove={follow} onPointerLeave={home}>
      <motion.div style={{ x, y }}>
        <Link
          href="/sign-up"
          onFocus={onFocus}
          className="block rounded-full border-[3px] border-ink bg-mustard px-10 py-4 text-xl font-extrabold text-ink shadow-[0_5px_0_var(--ink)] transition-[transform,box-shadow] duration-150 active:translate-y-[3px] active:scale-[0.97] active:shadow-[0_2px_0_var(--ink)]"
        >
          <motion.span className="block" style={{ transform: label }}>
            Start tracking
          </motion.span>
        </Link>
      </motion.div>
    </div>
  );
}

const DROPS = "M-168 8l-26-20M-176 26l-32-4M-150-6l-10-26M168 8l26-20M176 26l32-4M150-6l10-26";

/** The fold runs over FOLD of the scroll in five steps; this is where step u lands. */
const FOLD = [0.03, 0.6];
const at = (u: number) => FOLD[0] + ((FOLD[1] - FOLD[0]) * u) / 5;

/**
 * How big the paper can be while it folds: the flat sheet about 58% of the stage, every shape inside
 * the screen, and `lower` px further down when the heading above needs the room.
 */
function useFit(box: RefObject<HTMLDivElement | null>, heading: RefObject<HTMLHeadingElement | null>) {
  const [fit, setFit] = useState({ flat: 1, folded: 1, boat: 1, lower: 0 });
  useEffect(() => {
    const measure = () => {
      const stage = box.current!.parentElement!;
      const { clientWidth: width, clientHeight: height } = stage;
      const size = box.current!.offsetWidth;
      const unit = size / 420; // the boat's viewBox
      const flat = Math.min((0.58 * height) / (340 * unit), (0.69 * width) / (240 * unit));
      const centre = box.current!.offsetTop + size / 2;
      const clear = heading.current!.offsetTop + heading.current!.offsetHeight + 16 + flat * 170 * unit;
      setFit({
        flat,
        folded: Math.min(1.5, (0.84 * width) / (278 * unit)),
        boat: Math.min(1.5, (0.86 * width) / (378 * unit)),
        lower: Math.max(0.56 * height, clear) - centre,
      });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(box.current!.parentElement!);
    observer.observe(heading.current!);
    return () => observer.disconnect();
  }, [box, heading]);
  return fit;
}

export function BoatScene() {
  const section = useRef<HTMLElement>(null);
  const { progress: p, still } = useScene(section);

  const box = useRef<HTMLDivElement>(null);
  const opening = useRef<HTMLHeadingElement>(null);
  const fit = useFit(box, opening);

  const fold = useTransform(p, FOLD, [0, 1]);
  // Big while folding (it grows once the first flap is past upright), back to size as it drops.
  const zoom = useTransform(p, [at(0.4), at(1), at(4), 0.58, 0.68], [fit.flat, fit.folded, fit.folded, fit.boat, 0.8]);
  const fall = useTransform(p, [0.6, 0.66, 0.69, 0.72], [0, 17.5, 14.5, 16]);
  const lower = useTransform(p, [0.6, 0.66], [fit.lower, 0]);
  const drop = useMotionTemplate`calc(${fall}svh + ${lower}px)`;

  const asking = useTransform(p, [0.45, 0.55], [1, 0]);
  const lift = useTransform(p, [0.45, 0.55], [0, -48]);
  const asked = useTransform(asking, (v) => (v > 0 ? "visible" : "hidden"));
  const sail = useTransform(p, [0.72, 1], [0, 1]);
  // Drifts right as far as the screen allows, hull still in view.
  const drift = useMotionTemplate`calc(${sail} * min(15vw, 50vw - var(--s) * 0.42))`;
  const rock = useTransform(p, [0.63, 0.68, 0.74, 0.82, 0.9, 1], [0, -7, 5, -4, 3, -1.5]);

  // A gentle bob that only starts once the boat is on the water.
  // The bob needs a clock; it only ticks while the scene is near the screen.
  const near = useInView(section, { margin: "25% 0px" });
  const time = useMotionValue(0);
  useEffect(() => {
    if (!near || still) return;
    let frame = requestAnimationFrame(function tick(now) {
      time.set(now);
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [near, still, time]);
  const afloat = useTransform(p, [0.64, 0.74], [0, still ? 0 : 1]);
  const bob = useTransform(() => afloat.get() * Math.sin(time.get() / 620) * 5);
  const sway = useTransform(() => afloat.get() * Math.sin(time.get() / 830) * 1.4);

  const tide = useTransform(p, [0.47, 0.62], ["45svh", "0svh"]);
  const swellBack = useTransform(p, [0.47, 1], ["0%", "-10%"]);
  const swellFront = useTransform(p, [0.47, 1], ["-25%", "-5%"]);
  const splash = useTransform(p, [0.645, 0.665, 0.73], [0, 1, 0]);
  const splashSize = useTransform(p, [0.645, 0.73], [0.75, 1.2]);
  const sunrise = useTransform(p, [0.7, 1], ["60svh", "0svh"]);

  const words = useTransform(p, [0.7, 0.82], [0, 1]);
  const rise = useTransform(p, [0.7, 0.82], [32, 0]);
  // Never visibility:hidden, so the button stays in the tab order. Tabbing to it early plays the scene out.
  const clickable = useTransform(words, (v) => (v > 0.05 ? "auto" : "none"));
  const reveal = (event: FocusEvent<HTMLAnchorElement>) => {
    const scene = section.current!;
    if (words.get() === 1 || !event.target.matches(":focus-visible")) return;
    window.scrollTo({ top: scene.getBoundingClientRect().bottom + window.scrollY - window.innerHeight });
  };

  return (
    <section id="boat" ref={section} className="relative text-tone-fg motion-safe:h-[420svh]">
      <div className="relative h-svh min-h-[600px] overflow-hidden motion-safe:sticky motion-safe:top-0">
        <motion.div className="absolute inset-x-0 top-0 px-5 pt-[max(112px,14svh)] text-center motion-reduce:hidden" style={{ opacity: asking, y: lift, visibility: asked }}>
          <h2 ref={opening} className="display text-[clamp(2.4rem,6.4vw,5.4rem)]">
            Sab likh liya? <span className="whitespace-nowrap">Fold it.</span>
          </h2>
        </motion.div>

        <motion.div className="relative z-10 px-5 pt-[max(112px,14svh)] text-center" style={{ opacity: words, y: rise, pointerEvents: clickable }}>
          <h2 className="display text-[clamp(2.4rem,6.4vw,5.4rem)]">
            Hisaab ho gaya. <span className="whitespace-nowrap">Ab chill.</span>
          </h2>
          <p className="mx-auto mt-4 max-w-md text-[clamp(1.05rem,1.5vw,1.3rem)]">Accounts are done. Go do something else.</p>
          <div className="mt-1">
            <Magnetic still={still} onFocus={reveal} />
          </div>
        </motion.div>

        <motion.div
          aria-hidden
          className="absolute right-[7vw] top-[52svh] h-[clamp(56px,10vw,132px)] w-[clamp(56px,10vw,132px)] rounded-full border-[6px] border-ink bg-mustard"
          style={{ y: sunrise }}
        />

        <motion.div className="absolute inset-x-0 top-[65svh] h-[37svh] text-peri" style={{ y: tide }} aria-hidden>
          <motion.div className="h-full w-[max(200%,1400px)]" style={{ x: swellBack }}>
            <Waves className="h-full w-full" />
          </motion.div>
        </motion.div>

        {/* --s is the boat's box: big enough to read each fold, within a phone's width */}
        <motion.div
          ref={box}
          className="absolute left-1/2 top-[55svh] -ml-[calc(var(--s)/2)] -mt-[calc(var(--s)/2)] h-[var(--s)] w-[var(--s)] [--s:min(94vw,64svh)]"
          style={{ x: drift, y: drop }}
        >
          <motion.div className="h-full w-full" style={{ scale: zoom, rotate: rock }}>
            <motion.div className="h-full w-full" style={{ y: bob, rotate: sway }}>
              <PaperBoat progress={fold} className="h-full w-full" />
            </motion.div>
          </motion.div>
          <motion.svg aria-hidden viewBox="-210 -105 420 210" overflow="visible" className="absolute inset-x-0 top-1/2 w-full motion-reduce:hidden" style={{ opacity: splash, scale: splashSize }}>
            <path d={DROPS} stroke="var(--cream)" strokeWidth={7} strokeLinecap="round" />
          </motion.svg>
        </motion.div>

        <motion.div
          className="pointer-events-none absolute inset-x-0 top-[77svh] h-[25svh]"
          style={{ y: tide, color: "color-mix(in srgb, var(--peri) 72%, var(--night))" }}
          aria-hidden
        >
          <motion.div className="h-full w-[max(200%,1400px)]" style={{ x: swellFront }}>
            <Waves className="h-full w-full" />
          </motion.div>
        </motion.div>
      </div>
    </section>
  );
}
