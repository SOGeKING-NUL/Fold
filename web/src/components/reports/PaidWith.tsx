import type { BreakdownRow } from "@/lib/api";
import { capitalize, formatINR } from "@/lib/format";

const SHADES = ["bg-cream", "bg-cream/65", "bg-cream/45", "bg-cream/30", "bg-cream/20"];

const methodName = (key: string) =>
  !key || key === "unknown" ? "Not noted" : key.toLowerCase() === "upi" ? "UPI" : capitalize(key);

export default function PaidWith({ methods }: { methods: BreakdownRow[] }) {
  const rows = methods.filter((m) => m.amount_minor > 0).sort((a, b) => b.amount_minor - a.amount_minor);
  const total = rows.reduce((sum, m) => sum + m.amount_minor, 0);

  return (
    <section aria-labelledby="paid" className="rounded-2xl border border-night-line bg-night-raised p-4">
      <h2 id="paid" className="text-xl font-bold">How you paid</h2>
      {total ? (
        <>
          <div aria-hidden className="mt-3 flex h-3 gap-0.5 overflow-hidden rounded-full">
            {rows.map((m, i) => (
              <span key={m.key} className={`min-w-1 ${SHADES[i % SHADES.length]}`} style={{ flexGrow: m.amount_minor, flexBasis: 0 }} />
            ))}
          </div>
          <ul className="mt-3 space-y-1.5 text-sm">
            {rows.map((m, i) => (
              <li key={m.key} className="flex items-center gap-2">
                <span aria-hidden className={`size-3 rounded-[3px] ${SHADES[i % SHADES.length]}`} />
                <span className="min-w-0 flex-1 truncate">{methodName(m.key)}</span>
                <span className="tnum text-cream-soft">{Math.round((m.amount_minor / total) * 100)}%</span>
                <span className="tnum w-24 text-right font-bold">{formatINR(m.amount_minor)}</span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="mt-2 text-cream-soft">Nothing spent in this window.</p>
      )}
    </section>
  );
}
