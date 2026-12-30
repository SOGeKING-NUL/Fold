"use client";

import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { MotionConfig } from "framer-motion";
import { TriangleAlert } from "lucide-react";
import BalanceCards from "@/components/BalanceCards";
import { Emote } from "@/components/art/Emote";
import { Receipt } from "@/components/landing/Receipt";
import { CATEGORIES, type DashboardData, type Period } from "@/lib/api";
import BiggestSpends from "./BiggestSpends";
import CategoryList, { type SetLimit } from "./CategoryList";
import { AddLimit, type Adder, categoryName } from "./LimitPopover";
import PaidWith from "./PaidWith";
import Segmented from "./Segmented";
import SpendChart from "./SpendChart";
import Summary from "./Summary";

const PERIODS = [["weekly", "Week"], ["monthly", "Month"], ["quarterly", "3 months"]] as const;

/** On wide screens the page fills the space between navbar and sea, and long lists scroll inside their panel. */
export const FIT = "flex flex-col gap-6 xl:h-[calc(100dvh-10rem)] xl:min-h-[40rem] xl:gap-4";
export const COLUMNS =
  "grid grid-cols-[minmax(0,1fr)] gap-6 xl:min-h-0 xl:flex-1 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_20rem] xl:grid-rows-[minmax(0,1fr)] xl:gap-4";

function LimitAlerts({ budgets }: { budgets: DashboardData["budgets"] }) {
  const flagged = budgets
    .filter((b) => b.status !== "ok")
    .sort((a, b) => b.spent_minor / b.limit_minor - a.spent_minor / a.limit_minor);
  if (!flagged.length) return null;
  const list = (status: "over" | "near") =>
    flagged
      .filter((b) => b.status === status)
      .map((b) => `${categoryName(b.category)} (${Math.floor((b.spent_minor / b.limit_minor) * 100)}%)`)
      .join(", ");
  const over = list("over");
  const near = list("near");
  return (
    <a
      href="#where"
      className={`flex items-start gap-2.5 rounded-xl border bg-night px-4 py-2.5 text-sm font-semibold hover:underline ${
        over ? "border-tomato-lift text-tomato-lift" : "border-mustard text-mustard"
      }`}
    >
      <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span>{[over && `Over limit this month: ${over}.`, near && `Close to the limit: ${near}.`].filter(Boolean).join(" ")}</span>
    </a>
  );
}

function isNewAccount(d: DashboardData) {
  return (
    !d.summary.expense_minor &&
    !d.summary.income_minor &&
    !d.previous_summary.expense_minor &&
    !d.previous_summary.income_minor &&
    !d.budgets.length &&
    d.recent_transactions.every((t) => t.type === "opening_balance")
  );
}

interface Props {
  data: DashboardData;
  /** The period asked for; differs from data.period while the new one is on its way. */
  period: Period;
  busy?: boolean;
  onPeriod: (p: Period) => void;
  onLimit: SetLimit;
}

export default function ReportsView({ data, period, busy, onPeriod, onLimit }: Props) {
  const empty = isNewAccount(data);
  // Held here: saving a first limit swaps the empty view out, and a failure swaps it back.
  const [addError, setAddError] = useState<string | null>(null);
  const adder: Adder = {
    error: addError,
    add: (category, limit) => {
      setAddError(null);
      onLimit(category, limit).catch((e) =>
        setAddError(`Couldn't save the ${categoryName(category)} limit. ${e instanceof Error ? e.message : ""}`)
      );
    },
  };

  return (
    <MotionConfig reducedMotion="user">
      <div className={empty ? "space-y-8" : FIT}>
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Emote name="coin" className="emote-pop size-16" />
            <div>
              <h1 className="display text-4xl">Reports</h1>
              <p className="mt-1 text-cream-soft">{data.period_label}</p>
            </div>
          </div>
          {!empty && (
            <div className="order-last w-full empty:hidden xl:order-none xl:w-auto">
              <LimitAlerts budgets={data.budgets} />
            </div>
          )}
          {!empty && <Segmented label="Period" options={PERIODS} value={period} onChange={onPeriod} />}
        </header>

        {empty ? (
          <>
            <Receipt className="mx-auto text-center">
              <Image src="/art/chai.webp" alt="" width={160} height={160} className="mx-auto h-40 w-auto" />
              <h2 className="mt-4 border-t-2 border-dashed border-ink/30 pt-4 text-lg font-bold">Nothing printed yet</h2>
              <p className="mt-2 text-sm text-ink-soft">
                Tell Fold one thing you spent on, like “chai 20 rupees”, and this page starts filling up.
              </p>
              <Link href="/chat" className="mt-5 inline-block rounded-full bg-ink px-5 py-2.5 font-sans font-bold text-cream transition active:scale-[0.97]">
                Add your first spend
              </Link>
            </Receipt>
            <div className="!mt-3 text-center">
              <AddLimit categories={CATEGORIES} adder={adder} side="center" />
            </div>
            <BalanceCards accounts={data.accounts} />
          </>
        ) : (
          <div aria-busy={busy} className={`${COLUMNS} transition-opacity duration-200 ${busy ? "opacity-50" : ""}`}>
            <div className="flex min-w-0 flex-col gap-6 xl:min-h-0 xl:gap-4">
              <Summary data={data} />
              <SpendChart data={data} />
            </div>
            <CategoryList data={data} onLimit={onLimit} adder={adder} />
            <div className="thin-scroll grid content-start gap-6 md:grid-cols-2 xl:grid-cols-1 xl:gap-4 xl:overflow-y-auto">
              <BiggestSpends spends={data.top_expenses} />
              <div className="space-y-6 xl:space-y-4">
                <PaidWith methods={data.by_payment_method} />
                <BalanceCards accounts={data.accounts} />
              </div>
            </div>
          </div>
        )}
      </div>
    </MotionConfig>
  );
}
