import { Receipt } from "@/components/landing/Receipt";
import { Emote, categoryEmote } from "@/components/art/Emote";
import type { Transaction } from "@/lib/api";
import { formatINR } from "@/lib/format";
import { categoryName } from "./LimitPopover";

export default function BiggestSpends({ spends }: { spends: Transaction[] }) {
  return (
    <section aria-labelledby="biggest">
      <Receipt className="mx-auto w-full!">
        <h2 id="biggest" className="border-b-2 border-dashed border-ink/30 pb-2 text-base font-bold">
          Biggest spends
        </h2>
        {spends.length ? (
          <ol>
            {spends.map((t) => (
              <li key={t.id} className="flex items-center gap-2.5 border-b border-dotted border-ink/25 py-2 text-sm">
                <Emote name={categoryEmote(t.category)} className="size-8" />
                <div className="min-w-0 flex-1">
                  <div className="flex justify-between gap-3">
                    <span className="min-w-0 break-words font-bold">{t.description || categoryName(t.category)}</span>
                    <span className="tnum shrink-0 font-bold">{formatINR(t.amount)}</span>
                  </div>
                  <div className="text-xs text-ink-soft">
                    {new Date(t.occurred_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}
                    {t.category && ` · ${categoryName(t.category)}`}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p className="py-3 text-sm">Nothing spent in this window.</p>
        )}
      </Receipt>
    </section>
  );
}
