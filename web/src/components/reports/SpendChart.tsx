"use client";

import { useState } from "react";
import { useReducedMotion } from "framer-motion";
import { Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { DashboardData } from "@/lib/api";
import { formatINR, formatINRShort } from "@/lib/format";
import { buildTrend, niceTicks, PERIOD_WORDS, type TrendRow } from "./math";
import Segmented from "./Segmented";

const MODES = [["total", "Running total"], ["day", "Each day"]] as const;

const dayLabel = (day: string | undefined, options: Intl.DateTimeFormatOptions) =>
  day ? new Date(day).toLocaleDateString("en-IN", { ...options, timeZone: "UTC" }) : "";

function Key({ className, children }: { className: string; children: React.ReactNode }) {
  return (
    <li className="flex items-center gap-2">
      <span aria-hidden className={`w-5 border-t-2 ${className}`} />
      {children}
    </li>
  );
}

export default function SpendChart({ data }: { data: DashboardData }) {
  const [mode, setMode] = useState<"total" | "day">("total");
  const still = !!useReducedMotion();
  const words = PERIOD_WORDS[data.period];
  const trend = buildTrend(data);
  const { rows, total, estimate, daysElapsed } = trend;
  const monthly = data.period === "monthly";
  const previousTotal = rows.at(-1)?.previous ?? 0;

  // A total limit line only means something when the limits cover nearly all the spending.
  // ponytail: 90% of spend is the cut-off; drop it if the API ever returns one overall budget.
  const limits = data.budgets.reduce((sum, b) => sum + b.limit_minor, 0);
  const covered = data.by_category
    .filter((c) => data.budgets.some((b) => b.category === c.key))
    .reduce((sum, c) => sum + c.amount_minor, 0);
  const limit = monthly && limits > 0 && covered >= total * 0.9 ? limits : null;

  const top =
    mode === "day"
      ? Math.max(0, ...rows.map((r) => r.daySpent ?? 0))
      : Math.max(total, previousTotal, estimate ?? 0, limit ?? 0);
  const ticks = niceTicks(top);

  let verdict: string;
  if (estimate !== null) {
    const by = dayLabel(trend.lastDay, { day: "numeric", month: "short" });
    const against = limit ?? previousTotal;
    const gap = estimate - against;
    const tail = !against
      ? ""
      : `, ${formatINR(Math.round(Math.abs(gap) / 100) * 100)} ${
          limit ? (gap > 0 ? "over your limits" : "inside your limits") : gap > 0 ? "more than all of last month" : "less than all of last month"
        }`;
    verdict = `At this pace you reach about ${formatINR(Math.round(estimate / 10000) * 10000)} by ${by}${tail}.`;
  } else if (monthly && daysElapsed < 3) {
    verdict = "A month-end estimate shows up after 3 days.";
  } else {
    verdict = `${formatINR(total)} so far, against ${formatINR(previousTotal)} in ${monthly ? "" : "the "}${words.before.toLowerCase()}.`;
  }

  const xLabel = (i: number) =>
    dayLabel(
      rows[i]?.day,
      data.period === "weekly" ? { weekday: "short" } : monthly ? { day: "numeric" } : { day: "numeric", month: "short" }
    );

  return (
    <section aria-labelledby="pace" className="relative rounded-2xl border border-night-line bg-night-raised p-4 sm:p-6 xl:flex xl:min-h-0 xl:flex-1 xl:flex-col xl:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-72 xl:basis-56">
          <h2 id="pace" className="text-xl font-bold">
            {monthly ? "Are you going to overshoot?" : "How it added up"}
          </h2>
          <p className="mt-1 text-sm text-cream-soft">{total || previousTotal ? verdict : "Nothing spent in this window."}</p>
        </div>
        <Segmented label="Chart view" options={MODES} value={mode} onChange={setMode} />
      </div>

      {total || previousTotal ? (
        <>
          <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-sm text-cream-soft">
            <Key className="border-mustard">{words.now}</Key>
            {mode === "total" && (
              <>
                <Key className="border-cream-soft/50">{words.before}</Key>
                {estimate !== null && <Key className="border-dashed border-mustard">Estimate</Key>}
                {limit !== null && <Key className="border-dashed border-tomato-lift">All limits, {formatINRShort(limit)}</Key>}
              </>
            )}
          </ul>
          <div className="mt-3 h-64 sm:h-80 xl:h-auto xl:min-h-0 xl:flex-1" role="img" aria-label={`Spending chart. ${verdict}`}>
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--night-line)" />
                <XAxis
                  dataKey="index"
                  tickFormatter={xLabel}
                  tick={{ fontSize: 12, fill: "var(--cream-soft)" }}
                  tickLine={false}
                  axisLine={{ stroke: "var(--night-line)" }}
                  minTickGap={16}
                />
                <YAxis
                  ticks={ticks}
                  domain={[0, ticks.at(-1) || 1]}
                  tickFormatter={formatINRShort}
                  tick={{ fontSize: 12, fill: "var(--cream-soft)" }}
                  tickLine={false}
                  axisLine={false}
                  width={52}
                />
                <Tooltip
                  cursor={mode === "day" ? { fill: "var(--night-line)", opacity: 0.4 } : { stroke: "var(--cream-soft)", strokeWidth: 1 }}
                  content={({ active, payload }) => {
                    const r = payload?.[0]?.payload as TrendRow | undefined;
                    if (!active || !r) return null;
                    const now = mode === "day" ? r.daySpent : (r.spent ?? r.projected);
                    const before = mode === "day" ? r.dayPrevious : r.previous;
                    const guessed = mode === "total" && r.spent === undefined;
                    return (
                      <div className="rounded-xl border border-night-line bg-night px-3 py-2 text-sm shadow-xl">
                        <p className="text-cream-soft">
                          {r.day ? dayLabel(r.day, { day: "numeric", month: "short" }) : `Day ${r.index + 1}`}
                        </p>
                        {now !== undefined && (
                          <p>
                            <b className="tnum">{formatINR(now)}</b> {guessed ? "estimated" : words.now.toLowerCase()}
                          </p>
                        )}
                        {before !== undefined && (
                          <p className="text-cream-soft">
                            <b className="tnum">{formatINR(before)}</b> {words.before.toLowerCase()}
                          </p>
                        )}
                      </div>
                    );
                  }}
                />
                {mode === "day" ? (
                  <Bar dataKey="daySpent" fill="var(--mustard)" radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={!still} />
                ) : (
                  <>
                    {limit !== null && <ReferenceLine y={limit} stroke="var(--tomato-lift)" strokeWidth={2} strokeDasharray="8 5" />}
                    <Line dataKey="previous" stroke="var(--cream-soft)" strokeOpacity={0.5} strokeWidth={2} dot={false} isAnimationActive={!still} />
                    <Line dataKey="projected" stroke="var(--mustard)" strokeWidth={2} strokeDasharray="4 5" dot={false} isAnimationActive={!still} />
                    <Line
                      dataKey="spent"
                      stroke="var(--mustard)"
                      strokeWidth={3}
                      isAnimationActive={!still}
                      dot={({ key, cx, cy, index }) =>
                        index === daysElapsed - 1 ? (
                          <circle key={key} cx={cx} cy={cy} r={5} fill="var(--mustard)" stroke="var(--night-raised)" strokeWidth={2} />
                        ) : (
                          <g key={key} />
                        )
                      }
                    />
                  </>
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
          <div className="sr-only">
            <table>
              <caption>Spending by day</caption>
              <thead>
                <tr><th>Day</th><th>{words.now}</th><th>{words.before}</th></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.index}>
                    <th>{r.day ?? r.index + 1}</th>
                    <td>{r.daySpent !== undefined && formatINR(r.daySpent)}</td>
                    <td>{r.dayPrevious !== undefined && formatINR(r.dayPrevious)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </section>
  );
}
