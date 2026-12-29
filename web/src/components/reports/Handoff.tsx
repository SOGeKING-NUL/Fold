"use client";

import { useState } from "react";

// The reveal is one shimmer pass: content shows behind the band, the skeleton leaves ahead of it.
const css = `
@keyframes fold-sweep { from { mask-position: 100% 0 } to { mask-position: 0 0 } }
.fold-in, .fold-out { mask-size: 300% 100%; animation: fold-sweep 500ms var(--ease-out) both }
.fold-in { mask-image: linear-gradient(90deg, #000 33%, transparent 66%) }
.fold-out { mask-image: linear-gradient(90deg, transparent 33%, #000 66%); pointer-events: none }
@media (prefers-reduced-motion: reduce) { .fold-in, .fold-out { animation-duration: 1ms } }
`;

export default function Handoff({ skeleton, children }: { skeleton: React.ReactNode; children: React.ReactNode }) {
  const [done, setDone] = useState(false);
  const ready = !!children;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] [&>*]:[grid-area:1/1]">
      <style>{css}</style>
      {!done && (
        <div className={ready ? "fold-out" : ""} onAnimationEnd={(e) => e.animationName === "fold-sweep" && setDone(true)}>
          {skeleton}
        </div>
      )}
      {ready && <div className={done ? "" : "fold-in"}>{children}</div>}
    </div>
  );
}
