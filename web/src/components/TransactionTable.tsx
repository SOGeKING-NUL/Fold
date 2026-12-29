"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown } from "lucide-react";
import type { Transaction, TransactionPatch } from "@/lib/api";
import { capitalize, formatINR } from "@/lib/format";
import { Emote, categoryEmote } from "@/components/art/Emote";
import EditForm from "@/components/transactions/EditForm";
import { TYPE_LABELS, groupByDay, istDay } from "@/components/transactions/logic";

interface Props {
  transactions: Transaction[];
  showViewAll?: boolean;
  onViewAll?: () => void;
  /** With onSave and onDelete the rows can be edited and days show totals. Without them it is read-only. */
  onSave?: (tx: Transaction, patch: TransactionPatch) => Promise<void>;
  onDelete?: (tx: Transaction) => void;
  errors?: Record<number, string>;
  /** Day that may have more rows not loaded yet. */
  partialDay?: string;
}

const EASE = [0.22, 1, 0.36, 1] as const;
const fold = { opacity: 0, rotateX: -88, transition: { duration: 0.24, ease: EASE } };

function dayLabel(day: string): string {
  const today = istDay(new Date().toISOString());
  const daysAgo = (Date.parse(today) - Date.parse(day)) / 86_400_000;
  if (daysAgo === 0) return "Today";
  if (daysAgo === 1) return "Yesterday";
  return new Date(`${day}T00:00:00Z`).toLocaleDateString("en-IN", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: day.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric",
  });
}

export default function TransactionTable({
  transactions,
  showViewAll,
  onViewAll,
  onSave,
  onDelete,
  errors,
  partialDay,
}: Props) {
  const [editing, setEditing] = useState<number | null>(null);
  const editable = Boolean(onSave && onDelete);

  const close = (id: number) => {
    setEditing(null);
    requestAnimationFrame(() => document.getElementById(`tx-${id}`)?.focus());
  };

  if (!transactions.length) {
    return <p className="py-12 text-center text-cream-soft">No transactions yet.</p>;
  }

  return (
    <section>
      {showViewAll && (
        <div className="flex justify-end">
          <button onClick={onViewAll} className="h-10 cursor-pointer px-2 font-medium text-mustard hover:underline">
            View all
          </button>
        </div>
      )}
      <ul className="relative">
        <AnimatePresence initial={false} mode="popLayout">
          {/* One flat list, so a row whose date changes slides to its new day and keeps focus. */}
          {groupByDay(transactions).flatMap((group) => [
            <motion.li
              key={group.day}
              layout="position"
              exit={{ opacity: 0 }}
              className="flex w-full flex-wrap items-baseline justify-between gap-x-4 border-b-2 border-night-line pb-2 pt-7 first:pt-0"
            >
              <h2 className="text-lg font-semibold">{dayLabel(group.day)}</h2>
              {editable && (group.spent > 0 || group.received > 0) && (
                <p className="tnum font-mono text-sm text-cream-soft">
                  {group.spent > 0 && <span>spent {formatINR(group.spent)}</span>}
                  {group.spent > 0 && group.received > 0 && " · "}
                  {group.received > 0 && <span className="text-leaf-lift">+{formatINR(group.received)}</span>}
                  {group.day === partialDay && " so far"}
                </p>
              )}
            </motion.li>,
            ...group.rows.map((tx) => {
              const open = editing === tx.id;
              const body = <RowBody tx={tx} />;
              return (
                <motion.li
                  key={tx.id}
                  layout="position"
                  initial={{ opacity: 0, rotateX: -88 }}
                  animate={{ opacity: 1, rotateX: 0 }}
                  exit={fold}
                  style={{ transformOrigin: "top", transformPerspective: 700 }}
                  className={`w-full border-b border-night-line ${open ? "bg-night-raised" : "bg-night"}`}
                >
                  {editable ? (
                    <button
                      id={`tx-${tx.id}`}
                      type="button"
                      aria-expanded={open}
                      onClick={() => (open ? close(tx.id) : setEditing(tx.id))}
                      className="flex w-full cursor-pointer items-center gap-3 px-2 py-3 text-left transition-colors hover:bg-night-raised active:bg-night-raised sm:px-3"
                    >
                      {body}
                      <ChevronDown
                        aria-hidden
                        className={`size-4 shrink-0 text-cream-soft transition-transform duration-200 ${open ? "rotate-180" : ""}`}
                      />
                    </button>
                  ) : (
                    <div className="flex items-center gap-3 px-2 py-3 sm:px-3">{body}</div>
                  )}
                  {open && (
                    <EditForm
                      tx={tx}
                      onSave={(patch) => onSave!(tx, patch)}
                      onClose={() => close(tx.id)}
                      onDelete={() => {
                        setEditing(null);
                        onDelete!(tx);
                      }}
                    />
                  )}
                  {errors?.[tx.id] && (
                    <p role="alert" className="px-3 pb-3 text-sm text-tomato-lift">
                      Could not delete this. {errors[tx.id]}
                    </p>
                  )}
                </motion.li>
              );
            }),
          ])}
        </AnimatePresence>
      </ul>
    </section>
  );
}

function RowBody({ tx }: { tx: Transaction }) {
  const paid =
    tx.type === "transfer" && tx.to_account_name
      ? `${tx.account_name ?? "Deleted account"} to ${tx.to_account_name}`
      : tx.payment_provider || tx.account_name;
  const what = tx.type === "expense" || tx.type === "income" ? capitalize(tx.category) : TYPE_LABELS[tx.type];
  // Imported rows carry no real time of day.
  const time =
    tx.affects_balance &&
    new Date(tx.occurred_at).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" });
  const meta = [what, paid, time].filter(Boolean).join(" · ");
  const tone =
    tx.type === "income" ? "text-leaf-lift" : tx.type === "expense" ? "text-cream" : "text-cream-soft";

  return (
    <>
      <Emote name={tx.type === "expense" ? categoryEmote(tx.category) : "coin"} className="size-10" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{tx.description || TYPE_LABELS[tx.type]}</span>
        <span className="block text-sm text-cream-soft">
          {meta}
          {!tx.affects_balance && (
            <span className="ml-2 whitespace-nowrap rounded-sm border border-night-line px-1.5 text-xs">from statement</span>
          )}
        </span>
      </span>
      <span className={`tnum shrink-0 font-mono text-[0.95rem] ${tone}`}>
        {tx.type === "income" && "+"}
        {formatINR(tx.amount)}
      </span>
    </>
  );
}
