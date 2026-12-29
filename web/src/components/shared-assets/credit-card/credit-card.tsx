import { Nfc } from "lucide-react";

export function CreditCard({
    company = "Bank",
    cardNumber = "•••• •••• •••• ••••",
    cardHolder = "",
    width = 316,
}: {
    company?: string;
    cardNumber?: string;
    cardHolder?: string;
    width?: number;
}) {
    return (
        <div
            style={{ width: `min(${width}px, calc(100vw - 9rem))` }}
            className="mx-auto flex aspect-[316/190] flex-col justify-between rounded-2xl bg-cream p-5 text-left text-ink shadow-lg"
        >
            <div className="flex items-start justify-between gap-3">
                <span className="display text-xl">{company}</span>
                <Nfc aria-hidden className="size-6 shrink-0" />
            </div>
            <span aria-hidden className="h-7 w-10 rounded-md border-2 border-ink bg-mustard" />
            <div className="font-mono">
                <p className="tnum text-base font-bold">{cardNumber}</p>
                <p className="truncate text-xs text-ink-soft">{cardHolder}</p>
            </div>
        </div>
    );
}
