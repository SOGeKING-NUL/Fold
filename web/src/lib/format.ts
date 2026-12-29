export function formatINR(minor: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    // paise only when there are some, and then always both digits
    minimumFractionDigits: minor % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(minor / 100);
}

/** Short axis labels. Intl's en-IN compact writes thousands as "T", so do it by hand. */
export function formatINRShort(minor: number): string {
  const r = minor / 100;
  if (r >= 1e7) return `₹${+(r / 1e7).toFixed(1)}Cr`;
  if (r >= 1e5) return `₹${+(r / 1e5).toFixed(1)}L`;
  if (r >= 1e3) return `₹${+(r / 1e3).toFixed(1)}k`;
  return `₹${Math.round(r)}`;
}

export function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// Categorical set for the night surface, checked with the dataviz validator
// (dark, #1a2446, in this order). Always shown next to a name.
const COLORS: Record<string, string> = {
  food: "#c98500",
  travel: "#d95589",
  shopping: "#3987e5",
  entertainment: "#1fa06a",
  healthcare: "#8b7cf0",
  education: "#7f9e2c",
  utilities: "#2a9fb0",
  emi: "#d8574a",
  investment: "#b668c9",
  friends: "#d9632f",
  // transaction types, for rows that have no category
  expense: "#d8574a",
  income: "#1fa06a",
  transfer: "#3987e5",
};

export function categoryColor(key: string | null | undefined): string {
  return COLORS[key?.toLowerCase().trim() ?? ""] ?? "#8b90a8";
}

export function capitalize(s: string): string {
  if (!s) return s;
  return s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ");
}
