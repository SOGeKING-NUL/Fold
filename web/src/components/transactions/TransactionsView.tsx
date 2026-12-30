"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { MotionConfig, motion } from "framer-motion";
import { Check, Download } from "lucide-react";
import {
  exportTransactionsCsv,
  getAccounts,
  getTransactions,
  updateTransaction,
  type Account,
  type Transaction,
  type TransactionFilters,
  type TransactionPatch,
} from "@/lib/api";
import { Emote } from "@/components/art/Emote";
import BalanceCards from "@/components/BalanceCards";
import TransactionTable from "@/components/TransactionTable";
import Filters from "./Filters";
import ImportDialog from "./ImportDialog";
import { UndoToasts, usePendingDeletes } from "./deletes";
import { filtersFromParams, istDay } from "./logic";
import { PRIMARY, SECONDARY } from "./styles";

const PAGE_SIZE = 40;

interface Page {
  key: string;
  rows: Transaction[];
  total: number;
}

const newestFirst = (a: Transaction, b: Transaction) =>
  Date.parse(b.occurred_at) - Date.parse(a.occurred_at) || b.id - a.id;

const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");

/** Writes filters to the URL, which is the only place they live. */
function setFilters(patch: TransactionFilters) {
  const next = { ...filtersFromParams(new URLSearchParams(window.location.search)), ...patch };
  const query = new URLSearchParams(Object.entries(next).filter(([, value]) => value) as [string, string][]).toString();
  window.history.replaceState(null, "", query ? `?${query}` : window.location.pathname);
}

export default function TransactionsView({ getToken }: { getToken: () => Promise<string | null> }) {
  const router = useRouter();
  const params = useSearchParams();
  const query = params.toString();
  const filters = useMemo(() => filtersFromParams(new URLSearchParams(query)), [query]);

  const [version, setVersion] = useState(0);
  const [page, setPage] = useState<Page | null>(null);
  const [failed, setFailed] = useState<{ key: string; text: string } | null>(null);
  const [moreFor, setMoreFor] = useState("");
  const [moreError, setMoreError] = useState("");
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [exporting, setExporting] = useState<"idle" | "busy" | "done">("idle");
  const [exportError, setExportError] = useState("");

  const tokenSource = useRef(getToken);
  useEffect(() => {
    tokenSource.current = getToken;
  });
  const token = useCallback(() => tokenSource.current(), []);
  const auth = useCallback(async () => {
    const value = await token();
    if (value) return value;
    router.push("/login");
    throw new Error("Unauthorized");
  }, [token, router]);

  const accountsRequest = useRef(0);
  const refreshAccounts = useCallback(() => {
    const request = ++accountsRequest.current;
    // Balance cards are extra: if they fail, the list still works.
    auth().then(getAccounts).then((next) => request === accountsRequest.current && setAccounts(next), () => {});
  }, [auth]);
  useEffect(refreshAccounts, [refreshAccounts]);

  const key = `${version}?${query}`;
  useEffect(() => {
    let stale = false;
    auth()
      .then((t) => getTransactions(PAGE_SIZE, 0, t, filters))
      .then(
        (res) => {
          if (stale) return;
          setPage({ key, rows: res.transactions, total: res.total });
          setFailed(null);
          setMoreError("");
        },
        (e) => !stale && setFailed({ key, text: message(e) }),
      );
    return () => {
      stale = true;
    };
  }, [key, filters, auth]);

  const { pending, errors, remove, undo, flush } = usePendingDeletes(token, (id) => {
    setPage((p) => {
      if (!p?.rows.some((row) => row.id === id)) return p;
      return { ...p, rows: p.rows.filter((row) => row.id !== id), total: p.total - 1 };
    });
    refreshAccounts();
  });

  const hidden = new Set(pending.map((p) => p.tx.id));
  const rows = page?.rows ?? [];
  const visible = rows.filter((row) => !hidden.has(row.id));
  const total = (page?.total ?? 0) - (rows.length - visible.length);
  const hasMore = page !== null && rows.length < page.total;
  const busy = page?.key !== key;
  const loadingMore = moreFor === key;
  const filtered = Object.values(filters).some(Boolean);

  async function loadMore() {
    if (loadingMore || busy) return;
    setMoreFor(key);
    setMoreError("");
    // Rows whose delete is on its way may already be gone from the server; re-reading them is harmless.
    const inFlight = pending.filter((p) => p.sent && rows.some((row) => row.id === p.tx.id)).length;
    try {
      const res = await getTransactions(PAGE_SIZE, rows.length - inFlight, await auth(), filters);
      setPage((p) => {
        if (p?.key !== key) return p;
        const known = new Set(p.rows.map((row) => row.id));
        return { key, total: res.total, rows: [...p.rows, ...res.transactions.filter((row) => !known.has(row.id))] };
      });
    } catch (e) {
      setMoreError(message(e));
    }
    setMoreFor("");
  }

  async function save(tx: Transaction, patch: TransactionPatch) {
    const { transaction } = await updateTransaction(tx.id, patch, await auth());
    setPage((p) => p && { ...p, rows: p.rows.map((row) => (row.id === tx.id ? transaction : row)).sort(newestFirst) });
    // The row may now belong on another page or outside the filters, so read the list again.
    if (patch.occurred_at || filtered) setVersion((v) => v + 1);
    refreshAccounts();
  }

  async function exportCsv() {
    setExporting("busy");
    setExportError("");
    try {
      // The file must match the screen, so deletes still waiting for undo go first.
      await flush();
      const blob = await exportTransactionsCsv(filters, await auth());
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `fold-transactions-${istDay(new Date().toISOString())}.csv`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      setExporting("done");
      setTimeout(() => setExporting("idle"), 2000);
    } catch (e) {
      setExportError(message(e));
      setExporting("idle");
    }
  }

  return (
    <MotionConfig reducedMotion="user">
      <main className="mx-auto w-full max-w-[1600px] space-y-6 px-4 pb-24 pt-22 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex items-center gap-4">
            <Emote name="ticket" className="emote-pop size-16" />
            <h1 className="display text-4xl sm:text-5xl">Transactions</h1>
          </div>
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            <button type="button" onClick={exportCsv} disabled={exporting === "busy" || !total} className={`${SECONDARY} min-w-36 flex-auto sm:flex-none`}>
              {exporting === "done" ? <Check aria-hidden className="size-4" /> : <Download aria-hidden className="size-4" />}
              <span aria-live="polite">
                {exporting === "busy" ? "Preparing…" : exporting === "done" ? "Downloaded" : "Export CSV"}
              </span>
            </button>
            <ImportDialog auth={auth} onImported={() => (setVersion((v) => v + 1), refreshAccounts())} />
          </div>
        </div>
        {exportError && (
          <p role="alert" className="text-sm text-tomato-lift">
            Could not export. {exportError}
          </p>
        )}

        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 xl:grid-cols-[20rem_minmax(0,1fr)]">
          <div className="space-y-6 xl:sticky xl:top-22 xl:[&_search>label]:flex-auto xl:[&_search>select]:flex-auto">
            <BalanceCards accounts={accounts} />
            <Filters filters={filters} onChange={setFilters} />
          </div>

          <div id="ledger" tabIndex={-1} aria-busy={busy} className="rounded-2xl border border-night-line bg-night px-2 py-5 outline-none sm:px-5">
            {failed?.key === key ? (
              <div role="alert" className="space-y-3 py-10 text-center">
                <p>Could not load your transactions. {failed.text}</p>
                <button type="button" onClick={() => setVersion((v) => v + 1)} className={SECONDARY}>
                  Try again
                </button>
              </div>
            ) : !page ? (
              <Skeleton />
            ) : (
              <motion.div
                // The first load prints in over the space the skeleton held.
                initial={{ clipPath: "inset(-1% -1% 100% -1%)" }}
                animate={{ clipPath: "inset(-1% -1% -1% -1%)" }}
                transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
                className={`transition-opacity duration-150 ${busy ? "opacity-50" : ""}`}
              >
                {visible.length ? (
                  <TransactionTable
                    key={page.key}
                    transactions={visible}
                    onSave={save}
                    onDelete={remove}
                    errors={errors}
                    partialDay={hasMore ? istDay(rows[rows.length - 1].occurred_at) : undefined}
                  />
                ) : (
                  <div className="space-y-4 py-14 text-center">
                    <Emote name={filtered ? "ticket" : "chai"} className="mx-auto size-24" />
                    <p className="text-xl font-semibold">
                      {filtered ? "Nothing matches these filters." : "Nothing on the roll yet."}
                    </p>
                    {!filtered && (
                      <>
                        <p className="text-cream-soft">Tell Fold what you spent, or import a bank statement above.</p>
                        <Link href="/chat" className={PRIMARY}>
                          Add your first spend
                        </Link>
                      </>
                    )}
                  </div>
                )}
                {total > 0 && (
                  <div className="flex flex-col items-center gap-3 pt-8">
                    <p className="tnum text-sm text-cream-soft">
                      Showing {visible.length} of {total}
                    </p>
                    {hasMore && (
                      <button type="button" onClick={loadMore} disabled={loadingMore || busy} className={SECONDARY}>
                        {loadingMore ? "Loading…" : "Load more"}
                      </button>
                    )}
                    {moreError && (
                      <p role="alert" className="text-sm text-tomato-lift">
                        Could not load more. {moreError}
                      </p>
                    )}
                  </div>
                )}
              </motion.div>
            )}
          </div>
        </div>
      </main>
      <UndoToasts pending={pending} onUndo={undo} />
    </MotionConfig>
  );
}

function Skeleton() {
  return (
    <div role="status" aria-label="Loading transactions" className="animate-pulse motion-reduce:animate-none">
      <div className="h-9 border-b-2 border-night-line">
        <div className="h-5 w-24 rounded bg-night-raised" />
      </div>
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="flex h-[76px] items-center justify-between border-b border-night-line px-3">
          <div className="space-y-2">
            <div className="h-4 w-44 rounded bg-night-raised" />
            <div className="h-3 w-32 rounded bg-night-raised" />
          </div>
          <div className="h-4 w-16 rounded bg-night-raised" />
        </div>
      ))}
    </div>
  );
}
