import type { ReactNode } from "react";
import { ITEMS, TOTAL, rupees } from "./items";

/** Row height is fixed so scenes can line objects up with the row they print. */
export const ROW_H = 40;
export const RECEIPT_W = "min(340px, 78vw)";

const TOOTH = 12;
export const PAD = TOOTH + 14;
export const HEADER_H = 64;
export const TOTAL_H = 64;
/** Height of a FullReceipt, and where row i's centre sits inside it. */
export const RECEIPT_H = PAD * 2 + HEADER_H + ITEMS.length * ROW_H + TOTAL_H;
export const rowY = (i: number) => PAD + HEADER_H + i * ROW_H + ROW_H / 2;

const zig = (from: string, at: string, height: string) =>
  `conic-gradient(from ${from} at ${at}, #0000, #000 1deg 89deg, #0000 90deg) ${at} / ${TOOTH}px ${height} repeat-x`;
const torn = `${zig("-45deg", "bottom", "51%")}, ${zig("135deg", "top", "51%")}`;
/** Just the torn bottom edge, for a strip of paper that is still feeding out. */
export const tornBottom = zig("-45deg", "bottom", "100%");

/** A strip of till paper with torn zigzag ends. */
export function Receipt({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={`bg-receipt text-ink font-mono ${className}`}
      style={{ width: RECEIPT_W, padding: `${PAD}px 22px`, mask: torn, WebkitMask: torn }}
    >
      {children}
    </div>
  );
}

export function ReceiptLine({ item }: { item: (typeof ITEMS)[number] }) {
  return (
    <div className="flex items-center gap-3 text-[15px]" style={{ height: ROW_H }}>
      <span className="font-bold whitespace-nowrap">{item.label}</span>
      <span className="flex-1 border-b-2 border-dotted border-ink/25" />
      <span className="text-xs text-ink-soft">{item.paid}</span>
      <span className="tnum font-bold">{rupees(item.amount)}</span>
    </div>
  );
}

/** The finished receipt: header, every item, total. */
export function FullReceipt({
  row = (item) => <ReceiptLine item={item} />,
  total = rupees(TOTAL),
  className,
}: {
  row?: (item: (typeof ITEMS)[number], i: number) => ReactNode;
  total?: ReactNode;
  className?: string;
}) {
  return (
    <Receipt className={className}>
      <div className="border-b-2 border-dashed border-ink/30 text-center" style={{ height: HEADER_H }}>
        <p className="text-3xl font-bold leading-none">FOLD</p>
        <p className="mt-2 text-xs text-ink-soft">aaj ka kharcha</p>
      </div>
      {ITEMS.map((item, i) => (
        <div key={item.id} className="relative" style={{ height: ROW_H }}>
          {row(item, i)}
        </div>
      ))}
      <div className="flex items-center justify-between border-t-2 border-dashed border-ink/30 text-xl font-bold" style={{ height: TOTAL_H }}>
        <span>TOTAL</span>
        <span className="tnum">{total}</span>
      </div>
    </Receipt>
  );
}
