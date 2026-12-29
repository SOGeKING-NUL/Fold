import type { Transaction, TransactionFilters } from "../../lib/api";

/** Rupees as typed ("1,234.50") to integer paise. Null unless it is above zero with at most two decimals. */
export function parseRupees(input: string): number | null {
  const match = /^(\d*)(?:\.(\d{0,2}))?$/.exec(input.trim().replace(/,/g, ""));
  if (!match) return null;
  const paise = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return paise > 0 && Number.isSafeInteger(paise) ? paise : null;
}

export const paiseToInput = (paise: number) => (paise / 100).toFixed(2).replace(/\.00$/, "");

const IST_MS = 5.5 * 60 * 60 * 1000;
const inIst = (iso: string) => new Date(Date.parse(iso) + IST_MS).toISOString();

/** YYYY-MM-DD of the instant in India. */
export const istDay = (iso: string) => inIst(iso).slice(0, 10);

/** Moves the instant to another IST day, keeping its time of day. */
export const withIstDay = (iso: string, day: string) =>
  new Date(`${day}T${inIst(iso).slice(11, 23)}+05:30`).toISOString();

export interface DayGroup {
  day: string;
  spent: number;
  received: number;
  rows: Transaction[];
}

/** Rows must already be sorted by time. Transfers and opening balances are in neither total. */
export function groupByDay(rows: Transaction[]): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const row of rows) {
    const day = istDay(row.occurred_at);
    let group = groups[groups.length - 1];
    if (group?.day !== day) groups.push((group = { day, spent: 0, received: 0, rows: [] }));
    group.rows.push(row);
    if (row.type === "expense") group.spent += row.amount;
    if (row.type === "income") group.received += row.amount;
  }
  return groups;
}

export const TYPE_LABELS: Record<Transaction["type"], string> = {
  expense: "Spent",
  income: "Income",
  transfer: "Transfer",
  opening_balance: "Opening balance",
};

/** Reads the page URL, dropping anything the server would reject. */
export function filtersFromParams(params: { get(name: string): string | null }): TransactionFilters {
  const day = (name: string) => {
    const value = params.get(name) ?? "";
    return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) ? value : undefined;
  };
  const type = params.get("type") ?? "";
  return {
    q: params.get("q") || undefined,
    category: params.get("category") || undefined,
    type: Object.hasOwn(TYPE_LABELS, type) ? (type as Transaction["type"]) : undefined,
    from: day("from"),
    to: day("to"),
  };
}
