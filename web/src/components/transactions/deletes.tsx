"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { deleteTransaction, type Transaction } from "@/lib/api";

const UNDO_MS = 5000;

interface Queued {
  timer: number;
  token: string | null;
  tokenReady: Promise<string | null>;
}

interface Pending {
  tx: Transaction;
  sent: boolean;
}

/** Deletes wait UNDO_MS before reaching the server, and go at once if the page is left or hidden. */
export function usePendingDeletes(getToken: () => Promise<string | null>, onDeleted: (id: number) => void) {
  const [pending, setPending] = useState<Pending[]>([]);
  const [errors, setErrors] = useState<Record<number, string>>({});
  const queue = useRef(new Map<number, Queued>());
  const done = useRef(onDeleted);
  useEffect(() => {
    done.current = onDeleted;
  });

  const send = useCallback(async (id: number) => {
    const entry = queue.current.get(id);
    if (!entry) return;
    queue.current.delete(id);
    clearTimeout(entry.timer);
    if (document.activeElement?.getAttribute("data-undo") === String(id)) document.getElementById("ledger")?.focus();
    setPending((list) => list.map((p) => (p.tx.id === id ? { ...p, sent: true } : p)));
    try {
      // No await when the token is already here: pagehide gives us no second turn.
      const token = entry.token ?? (await entry.tokenReady);
      if (!token) throw new Error("You are signed out.");
      await deleteTransaction(id, token);
      done.current(id);
    } catch (e) {
      setErrors((all) => ({ ...all, [id]: e instanceof Error ? e.message : "Try again." }));
    }
    setPending((list) => list.filter((p) => p.tx.id !== id));
  }, []);

  const flush = useCallback(() => Promise.all([...queue.current.keys()].map(send)), [send]);

  useEffect(() => {
    const onHide = () => void flush();
    const onVisibility = () => document.visibilityState === "hidden" && onHide();
    window.addEventListener("pagehide", onHide);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", onHide);
      document.removeEventListener("visibilitychange", onVisibility);
      onHide();
    };
  }, [flush]);

  const remove = useCallback(
    (tx: Transaction) => {
      if (queue.current.has(tx.id)) return;
      const entry: Queued = {
        timer: window.setTimeout(() => void send(tx.id), UNDO_MS),
        token: null,
        tokenReady: getToken().catch(() => null),
      };
      entry.tokenReady.then((token) => (entry.token = token));
      queue.current.set(tx.id, entry);
      setErrors((all) => {
        const rest = { ...all };
        delete rest[tx.id];
        return rest;
      });
      setPending((list) => [...list, { tx, sent: false }]);
    },
    [getToken, send],
  );

  const undo = useCallback((id: number) => {
    clearTimeout(queue.current.get(id)?.timer);
    queue.current.delete(id);
    setPending((list) => list.filter((p) => p.tx.id !== id));
    requestAnimationFrame(() => document.getElementById(`tx-${id}`)?.focus());
  }, []);

  return { pending, errors, remove, undo, flush };
}

export function UndoToasts({ pending, onUndo }: { pending: Pending[]; onUndo: (id: number) => void }) {
  return (
    <div aria-live="polite" className="fixed inset-x-3 bottom-16 z-50 flex flex-col items-center gap-2">
      <AnimatePresence mode="popLayout">
        {pending
          .filter((p) => !p.sent)
          .map(({ tx }) => (
            <motion.div
              key={tx.id}
              layout
              initial={{ opacity: 0, y: 24, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, transition: { duration: 0.14 } }}
              transition={{ type: "spring", stiffness: 420, damping: 30 }}
              className="relative flex w-full max-w-sm items-center gap-3 overflow-hidden rounded-2xl border border-night-line bg-night-raised py-2 pl-4 pr-2 shadow-2xl"
            >
              <p className="min-w-0 flex-1 truncate">
                Deleted. <span className="text-cream-soft">{tx.description}</span>
              </p>
              <button
                autoFocus
                data-undo={tx.id}
                onClick={() => onUndo(tx.id)}
                className="h-10 cursor-pointer rounded-full bg-mustard px-4 font-semibold text-ink active:scale-[0.97]"
              >
                Undo
              </button>
              <motion.span
                aria-hidden
                initial={{ scaleX: 1 }}
                animate={{ scaleX: 0 }}
                transition={{ duration: UNDO_MS / 1000, ease: "linear" }}
                className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-mustard"
              />
            </motion.div>
          ))}
      </AnimatePresence>
    </div>
  );
}
