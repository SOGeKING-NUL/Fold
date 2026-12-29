"use client";

import { useEffect, useRef, type RefObject } from "react";
import { ArtDefs } from "@/components/art";
import { Footer } from "@/components/Footer";
import { BoatScene } from "./BoatScene";
import { BudgetScene } from "./BudgetScene";
import { Faq } from "./Faq";
import { Hero } from "./Hero";
import { PrintScene } from "./PrintScene";
import { SidesScene } from "./SidesScene";
import { SortScene } from "./SortScene";

// With reduced motion nothing fades: each band of the page simply has its own colours.
const PAPER = "motion-reduce:bg-tone-bg motion-reduce:text-tone-fg motion-reduce:[--tone-bg:var(--paper)] motion-reduce:[--tone-fg:var(--ink)]";
const NIGHT = "motion-reduce:bg-tone-bg motion-reduce:text-tone-fg motion-reduce:[--tone-bg:var(--night)] motion-reduce:[--tone-fg:var(--cream)]";

const clamp = (t: number) => Math.min(1, Math.max(0, t));

/**
 * Paper turns to night once the receipt is printed, and back again when the boat sails.
 * Read straight off the layout each time, so any jump, reload or resize lands on the right tone.
 */
function useTone(main: RefObject<HTMLElement | null>, print: RefObject<HTMLDivElement | null>, night: RefObject<HTMLDivElement | null>, boat: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const { style } = document.documentElement;
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    let shown = -1;
    const apply = () => {
      const vh = innerHeight;
      let n: number;
      if (still.matches) {
        // No fade: the navbar takes the colour of whichever band is under it.
        const band = night.current!.getBoundingClientRect();
        n = band.top <= 32 && band.bottom > 32 ? 1 : 0;
      } else {
        const dusk = clamp((vh * 1.16 - print.current!.getBoundingClientRect().bottom) / (vh * 0.16));
        const sea = boat.current!.getBoundingClientRect();
        n = dusk - clamp((-sea.top / Math.max(1, sea.height - vh) - 0.9) / 0.06);
      }
      const percent = Math.round(clamp(n) * 100);
      if (percent === shown) return;
      shown = percent;
      style.setProperty("--tone-bg", `color-mix(in oklab, var(--night) ${percent}%, var(--paper))`);
      // Text flips halfway instead of fading, so it never turns the colour of the page.
      style.setProperty("--tone-fg", percent > 50 ? "var(--cream)" : "var(--ink)");
    };
    // Also fires when a section changes height without any scrolling.
    const watch = new ResizeObserver(apply);
    watch.observe(main.current!);
    addEventListener("scroll", apply, { passive: true });
    addEventListener("resize", apply);
    still.addEventListener("change", apply);
    return () => {
      watch.disconnect();
      removeEventListener("scroll", apply);
      removeEventListener("resize", apply);
      still.removeEventListener("change", apply);
      style.removeProperty("--tone-bg");
      style.removeProperty("--tone-fg");
    };
  }, [main, print, night, boat]);
}

export function Landing() {
  const mainRef = useRef<HTMLElement>(null);
  const printRef = useRef<HTMLDivElement>(null);
  const nightRef = useRef<HTMLDivElement>(null);
  const boatRef = useRef<HTMLDivElement>(null);
  useTone(mainRef, printRef, nightRef, boatRef);

  return (
    <main ref={mainRef} className="relative overflow-x-clip bg-tone-bg text-tone-fg">
      {/* Server-rendered so the first paint is already paper. */}
      <style>{":root{--tone-bg:var(--paper);--tone-fg:var(--ink)}"}</style>
      <ArtDefs />
      <div ref={printRef} className={PAPER}>
        <PrintScene>
          <Hero />
        </PrintScene>
      </div>
      <div ref={nightRef} className={NIGHT}>
        <SortScene />
        <SidesScene />
        <BudgetScene />
        <div ref={boatRef}>
          <BoatScene />
        </div>
      </div>
      <div className={PAPER}>
        <Faq />
        <Footer />
      </div>
    </main>
  );
}
