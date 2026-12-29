"use client";

import { Emote, accountEmote } from "@/components/art/Emote";
import { Account } from "@/lib/api";
import { formatINR } from "@/lib/format";

interface Props {
  accounts: Account[];
}

export default function BalanceCards({ accounts }: Props) {
  if (!accounts?.length) return null;

  return (
    <section>
      <h2 className="mb-3 text-xl font-bold text-cream">Balances</h2>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-3">
        {accounts.map((a) => (
          <li key={a.id} className="min-w-0 rounded-xl border border-night-line bg-night-raised px-4 py-3">
            <div className="flex items-center justify-between gap-2">
              <p className="truncate text-sm text-cream-soft">{a.name}</p>
              <Emote name={accountEmote(a.account_type)} className="size-8" />
            </div>
            <p className={`tnum text-xl font-bold ${a.balance < 0 ? "text-tomato-lift" : "text-cream"}`}>
              {formatINR(a.balance)}
            </p>
            <p className="text-xs text-cream-soft">
              {a.account_type.charAt(0).toUpperCase() + a.account_type.slice(1)}
              {a.account_number_last4 && ` ··${a.account_number_last4}`}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
