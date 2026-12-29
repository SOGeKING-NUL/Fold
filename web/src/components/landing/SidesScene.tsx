"use client";

import { motion, useTransform, type MotionValue } from "framer-motion";
import { useRef, type ReactNode } from "react";
import { Coin, Sprite } from "@/components/art";
import { ITEMS, rupees } from "./items";
import { tornBottom } from "./Receipt";
import { useScene } from "./SortScene";

const SHOES = ITEMS[2];
const OPENING = 10000;
// Takes whatever height the rows leave over, so a short screen shrinks the picture, not the figures.
const ART = "mx-auto my-2 min-h-0 w-full max-w-[140px] flex-1 basis-0";
const TORN = { mask: tornBottom, WebkitMask: tornBottom };
const PAGE = "absolute inset-0 flex flex-col bg-receipt px-[clamp(12px,2.2vw,32px)] py-[clamp(14px,2.4vw,30px)] font-mono text-ink [backface-visibility:hidden]";

function Page({ title, account, children }: { title: string; account: string; children: ReactNode }) {
  return (
    <>
      <h3 className="font-sans text-[clamp(1.05rem,2.2vw,1.75rem)] font-extrabold leading-tight">{title}</h3>
      <p className="mt-2 border-b-2 border-dashed border-ink/30 pb-2 text-[clamp(11px,1.3vw,17px)] uppercase">{account}</p>
      {children}
    </>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <p className="flex justify-between gap-2 pt-2 text-[clamp(11px,1.35vw,18px)]">
      <span>{label}</span>
      <span className="tnum whitespace-nowrap font-bold">{value}</span>
    </p>
  );
}

function Balance({ label, value }: { label: string; value: MotionValue<string> }) {
  return (
    <p className="mt-auto border-t-2 border-dashed border-ink/30 pt-2 text-[clamp(11px,1.2vw,14px)]">
      {label}
      <motion.span className="tnum block text-[clamp(1.6rem,min(3.6vw,6svh),3rem)] font-bold leading-tight">{value}</motion.span>
    </p>
  );
}

export function SidesScene() {
  const section = useRef<HTMLElement>(null);
  const { progress } = useScene(section);

  // The cover (the back of the left page) swings from the right side over to the left.
  const turn = useTransform(progress, [0.1, 0.5, 0.57, 0.62], [180, 8, -2.5, 0]);
  const lean = useTransform(progress, [0.1, 0.3, 0.55, 0.62], [0, -9, -1, 0]);
  const slide = useTransform(progress, [0.1, 0.5], ["-25%", "0%"]);
  const size = useTransform(progress, [0, 0.1], [0.92, 1]);
  const shade = useTransform(turn, (deg) => Math.sin((Math.min(180, Math.max(0, deg)) * Math.PI) / 180) * 0.5);
  const cast = useTransform(turn, [180, 100, 8], [0, 0.28, 0]);

  const moved = useTransform(progress, [0.4, 0.78], [0, SHOES.amount], { clamp: true });
  const left = useTransform(moved, (v) => rupees(OPENING - Math.round(v)));
  const right = useTransform(moved, (v) => rupees(Math.round(v)));
  const hop = useTransform(progress, [0.4, 0.78], [0, 1]);
  const chipX = useTransform(hop, [0, 1], ["-130%", "30%"]);
  const chipY = useTransform(hop, (v) => -Math.sin(v * Math.PI) * 76);
  const chipSpin = useTransform(hop, [0, 1], [-14, 10]);
  const chipShow = useTransform(progress, [0.38, 0.42, 0.76, 0.82], [0, 1, 1, 0]);

  return (
    <section id="sides" ref={section} className="relative text-tone-fg motion-safe:h-[260svh]">
      <div className="flex min-h-svh flex-col items-center justify-center gap-[clamp(20px,5svh,56px)] overflow-hidden px-4 pb-8 pt-24 motion-safe:sticky motion-safe:top-0 motion-safe:h-svh">
        <div className="text-center">
          <h2 className="display text-[clamp(2.1rem,5.4vw,4.2rem)]">Every rupee has two sides.</h2>
          <p className="mx-auto mt-3 max-w-2xl text-[clamp(1rem,1.4vw,1.2rem)]">
            Say &lsquo;GPay&rsquo; and Fold knows which bank account that is. The balance moves with every entry you add, and it won&rsquo;t let you spend money
            an account doesn&rsquo;t have.
          </p>
        </div>

        <motion.div
          className="relative h-[clamp(270px,42svh,340px)] sm:h-[clamp(360px,52svh,420px)] w-[min(880px,100%)] shrink-0 [perspective:2600px]"
          style={{ scale: size }}
        >
          <motion.div className="absolute inset-0 [transform-style:preserve-3d]" style={{ x: slide }}>
            {/* where it went */}
            <motion.div className="absolute inset-y-0 left-1/2 w-1/2 [transform-origin:left] [transform-style:preserve-3d]" style={{ rotateY: lean }}>
              <div className={PAGE} style={TORN}>
                <Page title="Where it went" account="Shopping">
                  <Row label={SHOES.label} value={`+${rupees(SHOES.amount)}`} />
                  <Sprite name={SHOES.id} className={ART} />
                  <Balance label="Spent" value={right} />
                </Page>
              </div>
              <div className="pointer-events-none absolute inset-y-0 left-0 w-14 bg-gradient-to-r from-ink/20 to-transparent" />
              <motion.div className="pointer-events-none absolute inset-0 bg-ink" style={{ opacity: cast }} />
            </motion.div>

            {/* where it came from, with the cover on its back */}
            <motion.div className="absolute inset-y-0 left-0 w-1/2 [transform-origin:right] [transform-style:preserve-3d]" style={{ rotateY: turn }}>
              <div className={PAGE} style={TORN}>
                <Page title="Where it came from" account="Savings account">
                  <Row label="Had" value={rupees(OPENING)} />
                  <Row label={`${SHOES.paid} ${SHOES.label}`} value={`−${rupees(SHOES.amount)}`} />
                  <Coin className={ART} />
                  <Balance label="Left" value={left} />
                </Page>
                <div className="pointer-events-none absolute inset-y-0 right-0 w-14 bg-gradient-to-l from-ink/20 to-transparent" />
                <motion.div className="pointer-events-none absolute inset-0 bg-ink" style={{ opacity: shade }} />
              </div>
              <div className={`${PAGE} items-center justify-center gap-3 text-center [transform:rotateY(180deg)]`} style={TORN}>
                <Sprite name={SHOES.id} className="w-[clamp(84px,11vw,170px)]" />
                <p className="text-[clamp(13px,1.6vw,20px)] font-bold">{SHOES.label}</p>
                <p className="tnum text-[clamp(1.8rem,3.6vw,3rem)] font-bold leading-none">{rupees(SHOES.amount)}</p>
                <p className="text-[clamp(11px,1.2vw,14px)]">paid with {SHOES.paid}</p>
                <motion.div className="pointer-events-none absolute inset-0 bg-ink" style={{ opacity: shade }} />
              </div>
            </motion.div>
          </motion.div>

          {/* the money crossing the crease */}
          <motion.div aria-hidden className="pointer-events-none absolute left-1/2 top-[50%] z-10 motion-reduce:hidden" style={{ x: chipX, y: chipY, rotate: chipSpin, opacity: chipShow }}>
            <Coin className="h-[clamp(64px,8vw,112px)] w-[clamp(64px,8vw,112px)] drop-shadow-lg" />
          </motion.div>
        </motion.div>
      </div>
    </section>
  );
}
