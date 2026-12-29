"use client";

import { useState } from "react";

const preventDefault = (e: Event) => e.preventDefault();
// The dialog closes while the finger is still down, so lifting it would click whatever is underneath.
// A native listener: it has to outlive the unmount, which React's delegated events do not.
const noGhostClick = (node: HTMLButtonElement | null) => {
  node?.addEventListener("touchend", preventDefault);
};

/** Fires only after a full hold by pointer, Space or Enter. Letting go drains the fill. */
export function HoldToDelete({ busy, onConfirm }: { busy: boolean; onConfirm: () => void }) {
  const [holding, setHolding] = useState(false);
  const stop = () => setHolding(false);
  const isKey = (key: string) => key === " " || key === "Enter";

  return (
    <button
      ref={noGhostClick}
      type="button"
      disabled={busy}
      onPointerDown={(e) => e.button === 0 && setHolding(true)}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onBlur={stop}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (!isKey(e.key)) return;
        e.preventDefault();
        if (!e.repeat) setHolding(true);
      }}
      onKeyUp={(e) => {
        if (!isKey(e.key)) return;
        e.preventDefault();
        stop();
      }}
      className={`relative touch-none select-none overflow-hidden rounded-xl border border-tomato/40 px-5 py-3 font-medium cursor-pointer disabled:opacity-50 ${holding ? "text-cream" : "text-tomato-lift"}`}
    >
      <span
        aria-hidden
        data-fill
        onTransitionEnd={() => {
          if (!holding) return;
          stop();
          onConfirm();
        }}
        className={`absolute inset-0 origin-left bg-tomato transition-[scale,opacity] ease-linear ${
          holding ? "scale-x-100 opacity-100 duration-[1200ms]" : "scale-x-0 duration-300 motion-reduce:scale-x-100 motion-reduce:opacity-0"
        }`}
      />
      <span className="relative">{busy ? "Deleting…" : "Hold to delete"}</span>
    </button>
  );
}
