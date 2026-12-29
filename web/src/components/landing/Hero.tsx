"use client";

import Link from "next/link";
import type { CSSProperties, PointerEvent } from "react";
import { BrushBlock } from "@/components/art";

/** Leans toward a nearby mouse; the label leans a little further than the pill. */
function MagneticStart() {
  const lean = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse" || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const el = e.currentTarget;
    const r = el.getBoundingClientRect();
    const pull = (d: number) => `${Math.max(-8, Math.min(8, d * 0.3))}px`;
    el.style.setProperty("--x", pull(e.clientX - r.left - r.width / 2));
    el.style.setProperty("--y", pull(e.clientY - r.top - r.height / 2));
  };
  const rest = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.style.setProperty("--x", "0px");
    e.currentTarget.style.setProperty("--y", "0px");
  };
  return (
    <div onPointerMove={lean} onPointerLeave={rest} className="group -m-6 p-6" style={{ "--x": "0px", "--y": "0px" } as CSSProperties}>
      <Link
        href="/sign-up"
        className="block rounded-full bg-ink px-8 py-4 text-lg font-bold text-cream translate-x-(--x) translate-y-(--y) transition-[translate,scale] duration-300 ease-(--ease-squash) group-hover:duration-150 group-hover:ease-out active:scale-[0.97]"
      >
        <span className="block translate-x-[calc(var(--x)*0.6)] translate-y-[calc(var(--y)*0.6)] transition-[translate] duration-150">
          Start tracking
        </span>
      </Link>
    </div>
  );
}

export function Hero() {
  return (
    <header className="relative flex h-svh min-h-[600px] flex-col px-5 pb-8 pt-[92px] lg:px-[5vw] lg:pb-6 lg:pt-[96px]">
      <BrushBlock className="pointer-events-none absolute -right-[8%] top-[45%] h-[24%] w-[104%] text-night lg:-right-[3%] lg:top-[50%] lg:h-[46%] lg:w-[58%]" />
      <h1 className="display relative text-[clamp(3.5rem,min(21vw,10.5svh),9rem)] sm:max-lg:text-[min(17vw,13svh)] lg:text-[clamp(3.5rem,min(13.2vw,22svh),13rem)]">
        Kharcha <br className="lg:hidden" />
        hua?
        <br />
        Bol do.
      </h1>
      {/* Above the object layer and opaque on small screens, so passing objects never tangle with the words. */}
      <div className="relative z-20 mt-auto max-w-xl max-lg:-mx-5 max-lg:-mb-8 max-lg:bg-paper max-lg:px-5 max-lg:pb-8 lg:my-auto lg:max-w-[min(30rem,36vw)]">
        <p className="text-[17px] leading-snug lg:text-lg lg:leading-normal xl:text-xl">
          Spent something? Just say it. Fold turns a voice note, a photo or one lazy line of Hinglish into a proper entry in your books.
        </p>
        <div className="mt-5 flex items-center gap-6 lg:mt-7">
          <MagneticStart />
          <a
            href="#print"
            className="rounded-md py-3 text-lg font-semibold underline decoration-2 underline-offset-[6px] transition-[scale] active:scale-[0.97]"
          >
            Watch it work
          </a>
        </div>
      </div>
    </header>
  );
}
