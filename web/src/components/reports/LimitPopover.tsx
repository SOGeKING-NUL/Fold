"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Emote, categoryEmote } from "@/components/art/Emote";
import { capitalize } from "@/lib/format";

export const categoryName = (key: string) => (key === "emi" ? "EMI" : capitalize(key));

/** Open state that closes on Escape (focus back on the trigger) or a press outside `wrap`. */
export function usePopover() {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => !wrap.current?.contains(e.target as Node) && setOpen(false);
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return { open, setOpen, wrap, trigger };
}

const SIDES = {
  up: ["bottom-full left-0 mb-2 w-80 max-w-[80vw]", "bottom left"],
  right: ["top-full right-0 mt-2 w-64", "top right"],
  center: ["top-full left-1/2 mt-2 w-80 max-w-[80vw] -translate-x-1/2", "top center"],
} as const;

export function Popover({ open, side, children }: { open: boolean; side: keyof typeof SIDES; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  // The last rows open past the edge of their scrolling list, or under the sea.
  useEffect(() => {
    if (open) box.current?.scrollIntoView({ block: "nearest" });
  }, [open]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={box}
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1, transition: { duration: 0.15 } }}
          exit={{ opacity: 0, scale: 0.95, transition: { duration: 0.1 } }}
          style={{ transformOrigin: SIDES[side][1] }}
          className={`absolute scroll-mb-16 rounded-2xl border border-night-line bg-night p-4 text-left shadow-2xl ${SIDES[side][0]}`}
        >
          {children}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function LimitForm({ name, initial = "", onSave, onRemove }: {
  name: string;
  initial?: string;
  onSave: (limit_minor: number) => void;
  onRemove?: () => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave(Math.round(Number(value) * 100));
      }}
    >
      <label className="text-sm text-cream-soft">
        Monthly limit for {name}
        <span className="mt-2 flex items-center gap-1 rounded-lg border border-night-line px-3 text-cream focus-within:border-mustard">
          ₹
          <input
            autoFocus
            required
            type="number"
            inputMode="decimal"
            min="1"
            max="100000000"
            step="0.01"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className="tnum w-full min-w-0 appearance-none [appearance:textfield] bg-transparent py-2 text-lg font-bold outline-none [&::-webkit-inner-spin-button]:appearance-none"
          />
        </span>
      </label>
      <div className="mt-3 flex items-center justify-between gap-2">
        <button type="submit" className="cursor-pointer rounded-full bg-mustard px-4 py-1.5 text-sm font-bold text-ink active:scale-[0.97]">
          Save limit
        </button>
        {onRemove && (
          <button type="button" onClick={onRemove} className="cursor-pointer text-sm text-tomato-lift hover:underline">
            Remove
          </button>
        )}
      </div>
    </form>
  );
}

export interface Adder {
  add: (category: string, limit_minor: number) => void;
  error: string | null;
}

/** "Add a limit" for categories that have no row yet: pick one, then the same form. */
export function AddLimit({ categories, adder, side }: { categories: readonly string[]; adder: Adder; side: "up" | "center" }) {
  const { open, setOpen, wrap, trigger } = usePopover();
  const [picked, setPicked] = useState<string | null>(null);

  return (
    <>
      {categories.length > 0 && (
        <div ref={wrap} className={`relative inline-block ${open ? "z-30" : ""}`}>
          <button
            ref={trigger}
            type="button"
            aria-expanded={open}
            onClick={() => {
              setPicked(null);
              setOpen(!open);
            }}
            className="cursor-pointer text-sm text-cream-soft underline-offset-4 hover:text-cream hover:underline"
          >
            Add a limit
          </button>
          <Popover open={open} side={side}>
            {picked ? (
              <LimitForm
                name={categoryName(picked)}
                onSave={(limit) => {
                  setOpen(false);
                  trigger.current?.focus();
                  adder.add(picked, limit);
                }}
              />
            ) : (
              <ul aria-label="Pick a category" className="grid grid-cols-2 gap-1">
                {categories.map((key, i) => (
                  <li key={key}>
                    <button
                      type="button"
                      autoFocus={i === 0}
                      onClick={() => setPicked(key)}
                      className="flex w-full cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm hover:bg-night-raised"
                    >
                      <Emote name={categoryEmote(key)} className="size-6" />
                      {categoryName(key)}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Popover>
        </div>
      )}
      <p aria-live="polite" className="text-sm text-tomato-lift">{adder.error}</p>
    </>
  );
}
