"use client";

import { useEffect, useRef, useState } from "react";
import { useAuth } from "@clerk/nextjs";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { Emote, categoryEmote } from "@/components/art/Emote";
import { CATEGORIES, updateTransaction, type Budget } from "@/lib/api";

export const categoryName = (key: string) =>
  key === "emi" ? "EMI" : key.charAt(0).toUpperCase() + key.slice(1);

export function budgetLine({ category, limit_minor, spent_minor, status }: Budget) {
  const name = categoryName(category);
  return status === "over"
    ? `${name} is ₹${((spent_minor - limit_minor) / 100).toLocaleString("en-IN")} over this month's limit.`
    : `${name} is at ${Math.round((spent_minor / limit_minor) * 100)}% of this month's limit.`;
}

export function CategoryPicker({
  transactionId,
  category,
  onChanged,
}: {
  transactionId: number;
  category?: string;
  onChanged: (id: number, category: string) => void;
}) {
  const { getToken } = useAuth();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const items = rootRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]');
    (rootRef.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]') ?? items?.[0])?.focus();
    const onPointer = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open]);

  const close = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) return;
    if (e.key === "Escape") return close();
    if (e.key === "Tab") return setOpen(false);
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 2, ArrowUp: -2 }[e.key];
    if (!step) return;
    e.preventDefault();
    const items = [...rootRef.current!.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(at + step + items.length) % items.length].focus();
  };

  const choose = async (next: string) => {
    close();
    if (next === category) return;
    setSaving(true);
    setError(null);
    try {
      const token = await getToken();
      if (!token) throw new Error("Please sign in again.");
      await updateTransaction(transactionId, { category: next }, token);
      onChanged(transactionId, next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not change the category.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div ref={rootRef} onKeyDown={onKeyDown} className="relative border-t border-night-line pt-3 text-sm text-cream-soft">
      Wrong category?{" "}
      <button
        ref={triggerRef}
        type="button"
        disabled={saving}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="cursor-pointer font-semibold text-mustard underline underline-offset-2 disabled:opacity-60"
      >
        {saving ? "Saving…" : "Change it"}
      </button>
      {error && (
        <p role="alert" className="mt-2 text-tomato-lift">
          {error}
        </p>
      )}
      <MotionConfig reducedMotion="user">
        <AnimatePresence>
          {open && (
            <motion.div
              role="menu"
              aria-label="Category"
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1, transition: { duration: 0.15, ease: [0.22, 1, 0.36, 1] } }}
              exit={{ opacity: 0, scale: 0.95, transition: { duration: 0.1 } }}
              style={{ transformOrigin: "top left" }}
              className="absolute left-0 top-full z-20 mt-2 grid w-full max-w-xs grid-cols-2 gap-1 rounded-2xl bg-cream p-2 text-ink shadow-2xl"
            >
              {CATEGORIES.map((key) => (
                <button
                  key={key}
                  type="button"
                  role="menuitemradio"
                  aria-checked={key === category}
                  tabIndex={-1}
                  onClick={() => choose(key)}
                  className="flex cursor-pointer items-center gap-2 rounded-xl px-2 py-1.5 text-left font-semibold transition-colors hover:bg-ink/10 focus:bg-ink/10 aria-checked:bg-ink aria-checked:text-cream"
                >
                  <Emote name={categoryEmote(key)} className="size-7" />
                  {categoryName(key)}
                </button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </MotionConfig>
    </div>
  );
}
