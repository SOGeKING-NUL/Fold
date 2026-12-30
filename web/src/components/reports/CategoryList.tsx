"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, OctagonAlert, TriangleAlert } from "lucide-react";
import { CATEGORIES, type Budget, type CategoryRow, type DashboardData } from "@/lib/api";
import { Emote, categoryEmote } from "@/components/art/Emote";
import { formatINR } from "@/lib/format";
import { AddLimit, type Adder, categoryName, LimitForm, Popover, usePopover } from "./LimitPopover";
import { percentChange, PERIOD_WORDS } from "./math";

/** Resolves once saved; rejects after the caller has rolled back. null removes the limit. */
export type SetLimit = (category: string, limit_minor: number | null) => Promise<void>;

function Row({ row, budget, data, scale, onLimit, onRemove }: {
  row: CategoryRow;
  budget?: Budget;
  data: DashboardData;
  scale: number;
  onLimit: SetLimit;
  onRemove: (category: string) => void;
}) {
  const { open, setOpen, wrap, trigger } = usePopover();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [undo, setUndo] = useState<number | null>(null);
  const name = categoryName(row.key);
  const monthly = data.period === "monthly";

  useEffect(() => {
    if (undo === null) return;
    const timer = setTimeout(() => setUndo(null), 8000);
    return () => clearTimeout(timer);
  }, [undo]);

  async function save(limit: number | null) {
    const before = budget?.limit_minor ?? null;
    setOpen(false);
    setError(null);
    setUndo(null);
    setSaving(true);
    trigger.current?.focus();
    if (limit === null) onRemove(row.key);
    try {
      await onLimit(row.key, limit);
      if (limit === null) setUndo(before);
    } catch (e) {
      setError(`Couldn't ${limit === null ? "remove" : "save"} the limit. ${e instanceof Error ? e.message : ""}`);
    } finally {
      setSaving(false);
    }
  }

  const change = percentChange(row.amount_minor, row.previous_minor);
  const share = (minor: number) => Math.min(100, (minor / scale) * 100);
  // The bar is this window's spend; limits are per calendar month, so only the month view can mark one.
  const mark = monthly && budget && budget.limit_minor <= scale ? share(budget.limit_minor) : null;
  const over = monthly && budget ? Math.max(0, row.amount_minor - budget.limit_minor) : 0;
  const href = `/transactions?${new URLSearchParams({
    category: row.key,
    type: "expense",
    from: data.daily_trend[0]?.day ?? "",
    to: data.daily_trend.at(-1)?.day ?? "",
  })}`;

  return (
    <li className="group relative border-t border-night-line py-3.5 first:border-0 xl:py-2.5">
      <div className="flex items-center gap-2.5">
        <Emote name={categoryEmote(row.key)} className="size-9" />
        <Link href={href} className="min-w-0 flex-1 truncate font-semibold after:absolute after:inset-0 group-hover:underline">
          {name}
          <span className="sr-only">, see transactions</span>
        </Link>
        <span className="tnum font-bold">{formatINR(row.amount_minor)}</span>
        {!(CATEGORIES as readonly string[]).includes(row.key) ? (
          <span className="w-[5.5rem]" />
        ) : (
          <div ref={wrap} className={`relative w-[5.5rem] text-right ${open ? "z-30" : "z-10"}`}>
            <button
              ref={trigger}
              type="button"
              aria-disabled={saving}
              aria-expanded={open}
              aria-label={`${budget ? "Change" : "Set"} the monthly limit for ${name}`}
              onClick={() => !saving && setOpen(!open)}
              className="cursor-pointer rounded-full border border-night-line px-2.5 py-0.5 text-sm text-cream-soft transition hover:border-cream-soft hover:text-cream active:scale-[0.97] aria-disabled:cursor-wait aria-disabled:opacity-60"
            >
              {saving ? "Saving" : budget ? "Limit" : "+ Limit"}
            </button>
            <Popover open={open} side="right">
              <LimitForm
                name={name}
                initial={budget ? String(budget.limit_minor / 100) : ""}
                onSave={save}
                onRemove={budget ? () => save(null) : undefined}
              />
            </Popover>
          </div>
        )}
      </div>

      <div aria-hidden className="relative mt-2 h-2">
        <span className="absolute inset-0 rounded-r bg-night-line/40" />
        <span
          className="absolute inset-0 bg-cream/85 transition-[clip-path] duration-500 motion-reduce:transition-none"
          style={{ clipPath: `inset(0 ${100 - share(row.amount_minor - over)}% 0 0 round 0 4px 4px 0)` }}
        />
        {over > 0 && mark !== null && (
          <span
            className="absolute inset-0 bg-tomato-lift"
            style={{ clipPath: `inset(0 ${100 - share(row.amount_minor)}% 0 ${mark}% round 0 4px 4px 0)` }}
          />
        )}
        {mark !== null && <span className="absolute -inset-y-1 w-0.5 -translate-x-1/2 bg-mustard" style={{ left: `${mark}%` }} />}
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 xl:mt-1 text-sm text-cream-soft">
        <p className="flex items-center gap-1">
          {change === null ? (
            row.amount_minor > 0 && (monthly ? "Nothing last month" : `Nothing in the ${PERIOD_WORDS[data.period].before.toLowerCase()}`)
          ) : (
            <>
              {change > 0 ? <ArrowUp aria-hidden className="size-3.5" /> : change < 0 ? <ArrowDown aria-hidden className="size-3.5" /> : null}
              {change === 0 ? "Same as" : `${Math.abs(change)}% ${change > 0 ? "up" : "down"} on`} {PERIOD_WORDS[data.period].before.toLowerCase()}
            </>
          )}
        </p>
        {budget && (
          <p className={`flex items-center gap-1.5 ${budget.status === "over" ? "text-tomato-lift" : budget.status === "near" ? "text-mustard" : ""}`}>
            {budget.status === "over" && <OctagonAlert aria-hidden className="size-4" />}
            {budget.status === "near" && <TriangleAlert aria-hidden className="size-4" />}
            {saving
              ? `Limit ${formatINR(budget.limit_minor)}`
              : budget.status === "over"
                ? `${formatINR(budget.spent_minor - budget.limit_minor)} over ${formatINR(budget.limit_minor)}`
                : `${Math.floor((budget.spent_minor / budget.limit_minor) * 100)}% of ${formatINR(budget.limit_minor)}`}
            {!monthly && " this month"}
          </p>
        )}
      </div>

      <div aria-live="polite" className="relative z-10 text-sm">
        {error && <p className="mt-1 text-tomato-lift">{error}</p>}
        {undo !== null && (
          <p className="mt-1">
            Limit removed.{" "}
            <button type="button" onClick={() => save(undo)} className="cursor-pointer font-bold text-mustard underline">
              Undo
            </button>
          </p>
        )}
      </div>
    </li>
  );
}

export default function CategoryList({ data, onLimit, adder }: { data: DashboardData; onLimit: SetLimit; adder: Adder }) {
  // Keeps a category on screen after its limit goes, so Undo has somewhere to live.
  const [removed, setRemoved] = useState<string[]>([]);
  const spent = [...data.by_category].sort((a, b) => b.amount_minor - a.amount_minor);
  const extra = [...new Set([...data.budgets.map((b) => b.category), ...removed])]
    .filter((key) => !spent.some((r) => r.key === key))
    .sort();
  const rows = [...spent, ...extra.map((key) => ({ key, amount_minor: 0, previous_minor: 0 }))];
  const biggest = Math.max(1, ...rows.map((r) => r.amount_minor));
  const limits = data.period === "monthly" ? data.budgets.map((b) => b.limit_minor) : [];
  // Stretch for limits above the biggest spend, but never squash the bars by more than a third.
  const scale = Math.max(biggest, Math.min(Math.max(0, ...limits), biggest * 1.5));

  return (
    <section id="where" aria-labelledby="where-title" className="scroll-mt-32 rounded-2xl border border-night-line bg-night-raised p-4 sm:p-6 xl:flex xl:min-h-0 xl:flex-col xl:p-5">
      <h2 id="where-title" className="text-xl font-bold">Where it went</h2>
      {rows.length ? (
        <ul className="thin-scroll mt-2 xl:-mr-3 xl:min-h-0 xl:flex-1 xl:overflow-y-auto xl:pr-3">
          {rows.map((row) => (
            <Row
              key={row.key}
              row={row}
              budget={data.budgets.find((b) => b.category === row.key)}
              data={data}
              scale={scale}
              onLimit={onLimit}
              onRemove={(key) => setRemoved((list) => [...list, key])}
            />
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-cream-soft">Nothing spent in this window.</p>
      )}
      <div className="border-t border-night-line pt-3">
        <AddLimit categories={CATEGORIES.filter((c) => !rows.some((r) => r.key === c))} adder={adder} side="up" />
      </div>
    </section>
  );
}
