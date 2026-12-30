import { Suspense } from "react";
import DashboardClient from "@/components/DashboardClient";
import ReportsSkeleton from "@/components/reports/Skeleton";

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto mt-16 w-full max-w-[1600px] px-4 pb-24 pt-6 sm:px-8 xl:pb-18">
          <ReportsSkeleton />
        </main>
      }
    >
      <DashboardClient />
    </Suspense>
  );
}
