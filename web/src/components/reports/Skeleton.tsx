import { COLUMNS, FIT } from "./ReportsView";

const block = "animate-pulse rounded-2xl bg-night-raised motion-reduce:animate-none";

/** Same boxes as ReportsView, so nothing jumps when the data lands. */
export default function ReportsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading your report" className={FIT}>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className={`${block} h-16 w-56`} />
        <div className={`${block} h-10 w-60 !rounded-full`} />
      </div>
      <div className={COLUMNS}>
        <div className="flex flex-col gap-6 xl:min-h-0 xl:gap-4">
          <div className={`${block} h-52`} />
          <div className={`${block} h-[25rem] sm:h-[29rem] xl:h-auto xl:flex-1`} />
        </div>
        <div className={`${block} h-96 xl:h-auto`} />
        <div className={`${block} h-80 xl:h-auto`} />
      </div>
    </div>
  );
}
