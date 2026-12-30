"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@clerk/nextjs";
import { Budget, DashboardData, deleteBudget, getDashboard, Period, setBudget } from "@/lib/api";
import type { SetLimit } from "@/components/reports/CategoryList";
import { budgetStatus, withBudget } from "@/components/reports/math";
import ReportsView from "@/components/reports/ReportsView";
import ReportsSkeleton from "@/components/reports/Skeleton";
import Handoff from "@/components/reports/Handoff";

export default function DashboardClient() {
  const router = useRouter();
  const asked = useSearchParams().get("period");
  const period: Period = asked === "weekly" || asked === "quarterly" ? asked : "monthly";
  const { getToken, isLoaded } = useAuth();

  const [data, setData] = useState<DashboardData | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [failure, setFailure] = useState<{ request: string; message: string } | null>(null);
  const request = `${period}:${attempt}`;
  const error = failure?.request === request ? failure.message : null;

  useEffect(() => {
    if (!isLoaded) return;
    let stale = false;
    (async () => {
      try {
        const token = await getToken();
        if (!token) return router.push("/login");
        const next = await getDashboard(period, token);
        if (stale) return;
        setData(next);
        setFailure(null);
      } catch (e) {
        if (!stale) setFailure({ request, message: e instanceof Error ? e.message : "Failed to load" });
      }
    })();
    return () => {
      stale = true;
    };
    // getToken and router change identity between renders; refetch only on a new request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request, isLoaded]);

  const applyBudget = (category: string, budget: Budget | null) =>
    setData((d) => d && { ...d, budgets: withBudget(d.budgets, category, budget) });

  const setLimit: SetLimit = async (category, limit) => {
    if (!data) return;
    const before = data.budgets.find((b) => b.category === category) ?? null;
    const spent =
      before?.spent_minor ??
      (data.period === "monthly" ? (data.by_category.find((c) => c.key === category)?.amount_minor ?? 0) : 0);
    applyBudget(
      category,
      limit === null ? null : { category, limit_minor: limit, spent_minor: spent, status: budgetStatus(spent, limit) }
    );
    try {
      const token = await getToken();
      if (!token) throw new Error("Unauthorized");
      if (limit === null) await deleteBudget(category, token);
      else applyBudget(category, (await setBudget(category, limit, token)).budget);
    } catch (e) {
      applyBudget(category, before);
      throw e;
    }
  };

  return (
    <main className="mx-auto mt-16 w-full max-w-[1600px] px-4 pb-24 pt-6 sm:px-8 xl:pb-18">
      {error && (
        <div role="alert" className="mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-tomato-lift bg-night px-4 py-3">
          <p className="text-tomato-lift">Couldn&apos;t load your report. {error}</p>
          <button
            type="button"
            onClick={() => setAttempt((n) => n + 1)}
            className="cursor-pointer rounded-full bg-mustard px-4 py-1.5 text-sm font-bold text-ink"
          >
            Retry
          </button>
        </div>
      )}
      {(data || !error) && (
        <Handoff skeleton={<ReportsSkeleton />}>
          {data && (
            <ReportsView
              data={data}
              period={period}
              busy={data.period !== period && !error}
              onPeriod={(p) => {
                setFailure(null);
                window.history.replaceState(null, "", `/reports?period=${p}`);
              }}
              onLimit={setLimit}
            />
          )}
        </Handoff>
      )}
    </main>
  );
}
