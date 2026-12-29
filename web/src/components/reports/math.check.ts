// node --experimental-strip-types src/components/reports/math.check.ts
import assert from "node:assert/strict";
// @ts-expect-error Node needs the .ts extension, tsc rejects it
import { budgetStatus, buildTrend, niceTicks, percentChange, withBudget } from "./math.ts";

const days = (month: string, amounts: number[]) =>
  amounts.map((expense_minor, i) => ({
    day: `${month}-${String(i + 1).padStart(2, "0")}`,
    expense_minor,
    income_minor: 0,
  }));
const flat = (n: number, v = 100) => Array<number>(n).fill(v);
const monthly = (now: ReturnType<typeof days>, before: ReturnType<typeof days>) =>
  buildTrend({ period: "monthly", daily_trend: now, previous_daily_trend: before });

// empty data
const empty = monthly([], []);
assert.equal(empty.rows.length, 0);
assert.equal(empty.total, 0);
assert.equal(empty.estimate, null);

// first day of the month: no estimate yet, axis still covers the whole month
const first = monthly(days("2026-12", [500]), days("2026-11", flat(30)));
assert.equal(first.rows.length, 31);
assert.equal(first.estimate, null);
assert.ok(first.rows.every((r) => r.projected === undefined));
assert.equal(first.rows[0].spent, 500);
assert.equal(first.rows[1].spent, undefined);

// estimate appears on day 3, starts from today's total, ends at pace * month length
const third = monthly(days("2026-12", [300, 0, 300]), []);
assert.equal(third.estimate, 6200);
assert.equal(third.rows[2].projected, 600);
assert.equal(third.rows[30].projected, 6200);
assert.equal(third.rows[1].projected, undefined);

// 28-day month against a 31-day one: previous month is shown to its end
const feb = monthly(days("2026-02", flat(10)), days("2026-01", flat(31)));
assert.equal(feb.rows.length, 31);
assert.equal(feb.estimate, 2800);
assert.equal(feb.lastDay, "2026-02-28");
assert.equal(feb.rows[27].projected, 2800);
assert.equal(feb.rows[28].projected, undefined);
assert.equal(feb.rows[28].day, undefined);
assert.equal(feb.rows[30].previous, 3100);

// 31-day month against a 28-day one: previous total holds after its last day
const mar = monthly(days("2026-03", flat(30)), days("2026-02", flat(28)));
assert.equal(mar.rows.length, 31);
assert.equal(mar.rows[29].previous, 2800);
assert.equal(mar.rows[29].dayPrevious, undefined);

// zero previous spend
const fresh = monthly(days("2026-12", flat(5)), days("2026-11", flat(30, 0)));
assert.equal(fresh.rows[4].previous, 0);
assert.equal(percentChange(500, 0), null);
assert.equal(percentChange(150, 100), 50);
assert.equal(percentChange(50, 100), -50);

// weekly never estimates
const week = buildTrend({ period: "weekly", daily_trend: days("2026-12", flat(7)), previous_daily_trend: [] });
assert.equal(week.estimate, null);
assert.equal(week.rows.length, 7);
assert.equal(week.rows[0].previous, undefined);

assert.equal(budgetStatus(79, 100), "ok");
assert.equal(budgetStatus(80, 100), "near");
assert.equal(budgetStatus(100, 100), "near");
assert.equal(budgetStatus(101, 100), "over");

const b = { category: "food", limit_minor: 100, spent_minor: 0, status: "ok" as const };
assert.deepEqual(withBudget([b], "food", null), []);
assert.deepEqual(withBudget([], "food", b), [b]);

assert.deepEqual(niceTicks(0), [0]);
assert.ok(niceTicks(4_812_300).at(-1)! >= 4_812_300);

console.log("math ok");
