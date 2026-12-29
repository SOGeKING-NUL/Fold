const block = "animate-pulse rounded-2xl bg-night-raised motion-reduce:animate-none";

/** Same boxes as ReportsView, so nothing jumps when the data lands. */
export default function ReportsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading your report" className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className={`${block} h-16 w-56`} />
        <div className={`${block} h-10 w-60 !rounded-full`} />
      </div>
      <div className="grid gap-6 lg:grid-cols-[1.2fr_1fr] lg:items-center">
        <div className={`${block} h-36`} />
        <div className={`${block} h-24`} />
      </div>
      <div className={`${block} h-[25rem] sm:h-[29rem]`} />
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className={`${block} h-96`} />
        <div className={`${block} h-80`} />
      </div>
    </div>
  );
}
