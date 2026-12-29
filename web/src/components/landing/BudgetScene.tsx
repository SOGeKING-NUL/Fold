"use client";

import { motion, useMotionValue, useScroll, useSpring, useTransform, useVelocity, type MotionValue } from "framer-motion";
import { useRef, useState, useSyncExternalStore } from "react";
import { ITEMS, rupees } from "./items";
import { useStill } from "./SortScene";

const SPENT = ITEMS[2].amount;
const MIN = 1000;
const MAX = 6000;

const GLASS = "M36 24H164L144 244Q143 254 132 254H68Q57 254 56 244Z";

function Glass({ used }: { used: number }) {
  const colour = used > 1 ? "var(--tomato)" : used >= 0.8 ? "var(--chai-kadak)" : "var(--chai)";
  const move = "transition-[transform,fill,opacity] duration-500 ease-[var(--ease-squash)] motion-reduce:transition-none";
  return (
    <svg viewBox="0 0 212 270" className="h-auto w-[clamp(120px,15vw,190px)] shrink-0" aria-hidden>
      <clipPath id="budget-glass">
        <path d={GLASS} />
      </clipPath>
      <path d={GLASS} fill="none" stroke="var(--cream)" strokeWidth={17} strokeLinejoin="round" />
      <path d={GLASS} fill="var(--night-raised)" />
      <g clipPath="url(#budget-glass)">
        {/* the brim is the limit */}
        <path
          className={move}
          style={{ fill: colour, transform: `translateY(${34 + (1 - Math.min(1, used)) * 212}px)` }}
          d="M0 0q25-9 50 0t50 0t50 0t50 0V260H0Z"
        />
        <path d="M62 30L76 250M100 30V250M138 30L124 250" stroke="var(--cream)" strokeOpacity={0.3} strokeWidth={6} />
      </g>
      <path d="M8 76H208" stroke="var(--cream)" strokeWidth={3} strokeDasharray="7 7" />
      <text x="208" y="68" textAnchor="end" fill="var(--cream)" fontSize="15" className="font-mono">80%</text>
      <path d={GLASS} fill="none" stroke="var(--ink)" strokeWidth={8} strokeLinejoin="round" />
      <path d="M36 24H164" stroke="var(--ink)" strokeWidth={14} strokeLinecap="round" />
      <path d="M48 44L57 140" stroke="white" strokeOpacity={0.7} strokeWidth={6} strokeLinecap="round" />
      {/* spilling */}
      <g className={move} style={{ opacity: used > 1 ? 1 : 0, transform: `translateY(${used > 1 ? 0 : -24}px)` }} fill="var(--tomato)" stroke="var(--cream)" strokeWidth={3}>
        <path d="M22 30q-14 22 0 27q14-5 0-27Z" />
        <path d="M186 24q-12 19 0 24q12-5 0-24Z" />
        <path d="M14 76q-9 14 0 18q9-4 0-18Z" />
      </g>
    </svg>
  );
}

function Budget({ still }: { still: boolean }) {
  const [limit, setLimit] = useState(4000);
  const used = SPENT / limit;
  const at = ((limit - MIN) / (MAX - MIN)) * 100;

  // The bubble leans the way you drag it, then swings back.
  const value = useMotionValue(limit);
  const velocity = useVelocity(value);
  const tilt = useSpring(
    useTransform(velocity, (v) => (still ? 0 : Math.max(-15, Math.min(15, v / 450)))),
    { stiffness: 300, damping: 13 },
  );

  const status = used > 1 ? `Over by ${rupees(SPENT - limit)}.` : used >= 0.8 ? `Almost there. ${rupees(limit - SPENT)} left.` : `Theek hai. ${rupees(limit - SPENT)} left.`;
  const tone = used > 1 ? "text-tomato-lift" : used >= 0.8 ? "text-chai-kadak-lift" : "text-chai";

  return (
    <div>
      <h2 className="display text-[clamp(2.1rem,4.6vw,3.8rem)]">It nudges. <span className="block">It doesn&rsquo;t nag.</span></h2>
      <p className="mt-4 max-w-lg text-[clamp(1rem,1.4vw,1.2rem)]">
        Set a monthly limit for food, shopping, anything. Fold speaks up at 80%, and again when you cross it.
      </p>

      <div className="mt-10 flex items-end gap-[clamp(16px,3vw,40px)]">
        <Glass used={used} />
        <div className="min-w-0 flex-1 pb-2">
          <p className="text-[15px]">
            Shopping this month: <span className="tnum font-mono font-bold">{rupees(SPENT)}</span>
          </p>
          <p className={`mt-1 min-h-[2.6em] text-[clamp(1.35rem,2.6vw,2rem)] font-extrabold leading-tight transition-colors duration-200 ${tone}`}>
            {status}
          </p>
          <div className="relative mt-12">
            <div className="pointer-events-none absolute bottom-full mb-2 -translate-x-1/2" style={{ left: `calc(${at}% + ${16 - at * 0.32}px)` }}>
              <motion.div className="tnum origin-bottom whitespace-nowrap rounded-lg bg-receipt px-3 py-1 font-mono text-[15px] font-bold text-ink" style={{ rotate: tilt }}>
                {rupees(limit)}
                <span aria-hidden className="absolute left-1/2 top-full -ml-1.5 border-x-[6px] border-t-[7px] border-x-transparent border-t-receipt" />
              </motion.div>
            </div>
            <input
              type="range"
              min={MIN}
              max={MAX}
              step={100}
              value={limit}
              onChange={(event) => {
                setLimit(+event.target.value);
                value.set(+event.target.value);
              }}
              aria-label="Monthly shopping limit"
              aria-valuetext={`${rupees(limit)}. ${status}`}
              style={{ background: `linear-gradient(to right, var(--cream) ${at}%, var(--night-line) ${at}%)` }}
              className="block h-3 w-full cursor-grab touch-pan-y appearance-none rounded-full active:cursor-grabbing [&::-moz-range-thumb]:h-8 [&::-moz-range-thumb]:w-8 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-4 [&::-moz-range-thumb]:border-solid [&::-moz-range-thumb]:border-ink [&::-moz-range-thumb]:bg-mustard [&::-webkit-slider-thumb]:h-8 [&::-webkit-slider-thumb]:w-8 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-4 [&::-webkit-slider-thumb]:border-ink [&::-webkit-slider-thumb]:bg-mustard [&::-webkit-slider-thumb]:shadow-[0_0_0_3px_var(--cream)]"
            />
          </div>
          <p className="mt-3 flex justify-between text-[13px] text-cream-soft">
            <span>Drag your limit</span>
            <span className="tnum font-mono">{rupees(MAX)}</span>
          </p>
        </div>
      </div>
    </div>
  );
}

const ENTRIES = [
  ["03 NOV", "KIRANA STORE", 642],
  ["09 NOV", "PETROL PUMP", 1200],
  ["17 NOV", "METRO CARD", 500],
  ["28 NOV", "SELF TRANSFER", 5000],
] as const;
const PANEL = 58;

/** One leaf of the accordion: squashed and skewed alternately until it opens. */
function Fold({ index, open, children }: { index: number; open: MotionValue<number>; children: React.ReactNode }) {
  const odd = index % 2;
  const y = useTransform(open, (s) => -index * PANEL * (1 - s));
  const clipPath = useTransform(open, (s) => {
    const k = 18 * (1 - s);
    return odd ? `polygon(${k}px 0, calc(100% - ${k}px) 0, 100% 100%, 0 100%)` : `polygon(0 0, 100% 0, calc(100% - ${k}px) 100%, ${k}px 100%)`;
  });
  const shade = useTransform(open, (s) => (1 - s) * (odd ? 0.4 : 0.14));
  return (
    <motion.div className="relative origin-top bg-receipt px-5" style={{ height: PANEL, y, scaleY: open, clipPath }}>
      {children}
      <motion.span aria-hidden className="pointer-events-none absolute inset-0 bg-ink" style={{ opacity: shade }} />
    </motion.div>
  );
}

function Statement({ still }: { still: boolean }) {
  const sheet = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: sheet, offset: ["start 0.95", "start 0.6"] });
  const smooth = useSpring(useTransform(scrollYProgress, [0, 1], [0.07, 1]), { stiffness: 220, damping: 30 });
  const flat = useMotionValue(1);
  // Open in the server's HTML, so it can be read without JavaScript; it folds once the page is live.
  const live = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  const open = still || !live ? flat : smooth;
  const [ticked, setTicked] = useState<boolean[]>([true, true, true, false]);
  const count = ticked.filter(Boolean).length;

  return (
    <div>
      <h2 className="display text-[clamp(1.8rem,3.2vw,2.7rem)]">Old months count too.</h2>
      <p className="mt-4 max-w-md text-[clamp(1rem,1.4vw,1.2rem)]">
        Drop in a bank statement PDF and it fills in the entries. You tick what to keep before anything is saved.
      </p>
      <div ref={sheet} className="mt-8 max-w-md font-mono text-ink">
        <Fold index={0} open={open}>
          <p className="flex h-full items-center justify-between border-b-2 border-dashed border-ink/30 text-[14px] font-bold">
            <span>statement.pdf</span>
            <span className="text-ink-soft">NOV</span>
          </p>
        </Fold>
        {ENTRIES.map(([date, name, amount], i) => (
          <Fold key={name} index={i + 1} open={open}>
            <label className="flex h-full cursor-pointer items-center gap-3 border-b border-ink/15 text-[13px]">
              <input
                type="checkbox"
                checked={ticked[i]}
                onChange={() => setTicked(ticked.map((on, k) => (k === i ? !on : on)))}
                className="h-5 w-5 shrink-0 accent-leaf"
              />
              <span className="hidden text-ink-soft min-[420px]:inline">{date}</span>
              <span className={`flex-1 truncate font-bold transition-opacity ${ticked[i] ? "" : "opacity-40"}`}>{name}</span>
              <span className={`tnum font-bold transition-opacity ${ticked[i] ? "" : "opacity-40"}`}>{rupees(amount)}</span>
            </label>
          </Fold>
        ))}
        <Fold index={ENTRIES.length + 1} open={open}>
          <p aria-live="polite" className="flex h-full items-center justify-center text-[13px]">
            {count} of {ENTRIES.length} ticked. Nothing saved yet.
          </p>
        </Fold>
      </div>
    </div>
  );
}

export function BudgetScene() {
  const still = useStill();
  return (
    <section id="budget" className="mx-auto grid w-full max-w-6xl gap-24 px-5 py-[clamp(96px,16svh,180px)] text-tone-fg lg:grid-cols-[1.15fr_0.85fr] lg:gap-20">
      <Budget still={still} />
      <div className="lg:mt-28">
        <Statement still={still} />
      </div>
    </section>
  );
}
