/** Everything that gets printed on the landing page receipt. Amounts in rupees. */
export const ITEMS = [
  { id: "chai", label: "CHAI", amount: 20, paid: "CASH", category: "food" },
  { id: "auto", label: "AUTO", amount: 85, paid: "UPI", category: "travel" },
  { id: "shoe", label: "JOOTE", amount: 2499, paid: "GPAY", category: "shopping" },
  { id: "ticket", label: "MOVIE", amount: 320, paid: "UPI", category: "entertainment" },
  { id: "bulb", label: "BIJLI BILL", amount: 1140, paid: "UPI", category: "utilities" },
  { id: "medicine", label: "DAWAI", amount: 210, paid: "CASH", category: "healthcare" },
  { id: "samosa", label: "SAMOSA", amount: 30, paid: "CASH", category: "food" },
] as const;

export type ItemId = (typeof ITEMS)[number]["id"];

export const TOTAL = ITEMS.reduce((sum, item) => sum + item.amount, 0);

/** Totals per category, biggest first. */
export const BY_CATEGORY = Object.entries(
  ITEMS.reduce<Record<string, number>>((acc, item) => {
    acc[item.category] = (acc[item.category] ?? 0) + item.amount;
    return acc;
  }, {})
).sort((a, b) => b[1] - a[1]);

export const rupees = (n: number) => "₹" + n.toLocaleString("en-IN");
