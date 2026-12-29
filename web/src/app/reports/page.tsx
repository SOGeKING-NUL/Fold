import { Suspense } from "react";
import DashboardClient from "@/components/DashboardClient";
import ReportsSkeleton from "@/components/reports/Skeleton";

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto mt-16 w-full max-w-5xl px-4 pb-16 pt-8 sm:px-6">
          <ReportsSkeleton />
        </main>
      }
    >
      <DashboardClient />
    </Suspense>
  );
}
