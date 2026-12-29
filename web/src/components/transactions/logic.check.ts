// node --experimental-strip-types src/components/transactions/logic.check.ts
import assert from "node:assert/strict";
import type { Transaction } from "../../lib/api";
// @ts-expect-error Node needs the extension to run this file directly.
import { filtersFromParams, groupByDay, istDay, paiseToInput, parseRupees, withIstDay } from "./logic.ts";

assert.equal(parseRupees("1,234.50"), 123450);
assert.equal(parseRupees("0.1"), 10);
assert.equal(parseRupees("19.99"), 1999);
assert.equal(parseRupees("1.234"), null);
assert.equal(parseRupees(""), null);
assert.equal(parseRupees("-5"), null);
assert.equal(parseRupees("0"), null);
assert.equal(parseRupees("1e3"), null);
assert.equal(paiseToInput(123450), "1234.50");
assert.equal(paiseToInput(50000), "500");

const late = "2026-12-27T23:45:00+00:00";
assert.equal(istDay(late), "2026-12-28");
assert.equal(withIstDay(late, "2026-12-01"), "2026-11-30T23:45:00.000Z");

const row = (occurred_at: string, type: Transaction["type"], amount: number) => ({ occurred_at, type, amount }) as Transaction;
const groups = groupByDay([
  row(late, "expense", 100),
  row("2026-12-28T04:00:00+05:30", "income", 500),
  row("2026-12-27T12:00:00+05:30", "transfer", 900),
]);
assert.deepEqual(
  groups.map((g: { day: string; spent: number; received: number }) => [g.day, g.spent, g.received]),
  [["2026-12-28", 100, 500], ["2026-12-27", 0, 0]],
);

assert.deepEqual(
  filtersFromParams(new URLSearchParams("category=food&from=2026-12-01&to=nope&type=__proto__")),
  { q: undefined, category: "food", type: undefined, from: "2026-12-01", to: undefined },
);

console.log("logic.check ok");
