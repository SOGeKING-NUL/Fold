import { ArrowDown, ArrowUp, Minus } from "lucide-react";
import type { DashboardData } from "@/lib/api";
import { formatINR } from "@/lib/format";
import { PERIOD_WORDS } from "./math";

function Delta({ now, before, than, moreIsGood }: { now: number; before: number; than: string; moreIsGood: boolean }) {
  const diff = now - before;
  const Icon = before === 0 || diff === 0 ? Minus : diff > 0 ? ArrowUp : ArrowDown;
  const tone = diff === 0 || before === 0 ? "text-cream-soft" : diff > 0 === moreIsGood ? "text-leaf-lift" : "text-tomato-lift";
  return (
    <p className={`mt-1 flex items-start gap-1.5 text-sm ${tone}`}>
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
      {before === 0
        ? "Nothing to compare with yet"
        : diff === 0
          ? `Same as ${than}`
          : `${formatINR(Math.abs(diff))} ${diff > 0 ? "more" : "less"} than ${than}`}
    </p>
  );
}

export default function Summary({ data }: { data: DashboardData }) {
  const { summary: s, previous_summary: p } = data;
  const words = PERIOD_WORDS[data.period];
  const short = s.net_cashflow_minor < 0;
  const side = [
    { label: "Received", value: s.income_minor, before: p.income_minor },
    { label: short ? "Short by" : "Saved", value: s.net_cashflow_minor, before: p.net_cashflow_minor },
    ...(s.investment_minor ? [{ label: "Invested", value: s.investment_minor, before: p.investment_minor }] : []),
  ];

  return (
    <section aria-label="How you are doing" className="grid gap-6 rounded-2xl border border-night-line bg-night-raised p-4 sm:p-6 lg:grid-cols-[1.2fr_1fr] lg:items-center xl:grid-cols-1 xl:gap-4 xl:p-5">
      <div>
        <h2 className="text-lg text-cream-soft">Spent, {words.now.toLowerCase()}</h2>
        <p className="display tnum mt-1 break-words text-[clamp(3.25rem,13vw,6rem)] xl:text-[clamp(3.5rem,7.5dvh,5.5rem)]">{formatINR(Math.round(s.expense_minor / 100) * 100)}</p>
        <Delta now={s.expense_minor} before={p.expense_minor} than={words.than} moreIsGood={false} />
      </div>
      <dl className="divide-y divide-night-line border-t border-night-line lg:border-t-0 xl:flex xl:divide-x xl:divide-y-0 xl:border-t xl:pt-3">
        {side.map((f) => (
          <div key={f.label} className="flex flex-wrap items-baseline justify-between gap-x-4 py-2.5 xl:flex-1 xl:flex-col xl:flex-nowrap xl:justify-start xl:px-4 xl:py-0 xl:first:pl-0 xl:last:pr-0">
            <dt className="text-cream-soft">{f.label}</dt>
            <dd className={`tnum text-2xl font-bold ${f.value < 0 ? "text-tomato-lift" : ""}`}>{formatINR(Math.abs(f.value))}</dd>
            <dd className="basis-full xl:basis-auto xl:[@media(max-height:820px)]:hidden">
              <Delta now={f.value} before={f.before} than={words.than} moreIsGood />
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
