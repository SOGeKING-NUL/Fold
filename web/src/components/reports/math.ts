import type { Budget, BudgetStatus, DailyTrendPoint, DashboardData, Period } from "@/lib/api";

export const MIN_DAYS_FOR_ESTIMATE = 3;

export function cumulative(points: DailyTrendPoint[]): number[] {
  let sum = 0;
  return points.map((p) => (sum += p.expense_minor));
}

/** "2026-02-10" -> 28 */
export function daysInMonth(day: string): number {
  const [y, m] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function addDays(day: string, n: number): string {
  return new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);
}

/** Whole percent, or null when there is nothing to compare with. */
export function percentChange(now: number, before: number): number | null {
  return before === 0 ? null : Math.round(((now - before) / before) * 100);
}

/** Same thresholds as the API: near from 80%, over above 100%. */
export function budgetStatus(spent: number, limit: number): BudgetStatus {
  if (spent > limit) return "over";
  return spent * 5 >= limit * 4 ? "near" : "ok";
}

export function withBudget(budgets: Budget[], category: string, next: Budget | null): Budget[] {
  const rest = budgets.filter((b) => b.category !== category);
  return next ? [...rest, next] : rest;
}

export interface TrendRow {
  index: number;
  /** YYYY-MM-DD in the current window; undefined past the end of this month. */
  day?: string;
  spent?: number;
  daySpent?: number;
  /** Previous window's running total; holds its final value once that window has ended. */
  previous?: number;
  dayPrevious?: number;
  projected?: number;
}

export interface Trend {
  rows: TrendRow[];
  total: number;
  /** End-of-month estimate at the average daily pace. Monthly only. */
  estimate: number | null;
  daysElapsed: number;
  lastDay?: string;
}

export function buildTrend(
  data: Pick<DashboardData, "period" | "daily_trend" | "previous_daily_trend">
): Trend {
  const { period, daily_trend: now, previous_daily_trend: before } = data;
  const spent = cumulative(now);
  const previous = cumulative(before);
  const start = now[0]?.day;
  const elapsed = now.length;
  const total = spent.at(-1) ?? 0;
  const monthly = period === "monthly" && !!start;
  const monthDays = monthly ? daysInMonth(start) : elapsed;
  const pace = monthly && elapsed >= MIN_DAYS_FOR_ESTIMATE && total > 0 ? total / elapsed : null;

  const rows = Array.from({ length: Math.max(monthDays, before.length) }, (_, i): TrendRow => ({
    index: i,
    day: start && i < monthDays ? addDays(start, i) : undefined,
    spent: spent[i],
    daySpent: now[i]?.expense_minor,
    previous: previous[Math.min(i, previous.length - 1)],
    dayPrevious: before[i]?.expense_minor,
    projected:
      pace !== null && i >= elapsed - 1 && i < monthDays
        ? Math.round(total + pace * (i - (elapsed - 1)))
        : undefined,
  }));

  return {
    rows,
    total,
    estimate: pace === null ? null : Math.round(pace * monthDays),
    daysElapsed: elapsed,
    lastDay: monthly ? addDays(start, monthDays - 1) : now.at(-1)?.day,
  };
}

/** Round axis steps from zero that cover max. */
export function niceTicks(max: number): number[] {
  if (max <= 0) return [0];
  const rough = max / 4;
  const mag = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= rough)!;
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step);
}

export const PERIOD_WORDS: Record<Period, { now: string; before: string; than: string }> = {
  weekly: { now: "Last 7 days", before: "7 days before", than: "the 7 days before" },
  monthly: { now: "This month", before: "Last month", than: "this time last month" },
  quarterly: { now: "Last 3 months", before: "3 months before", than: "the 3 months before" },
};
