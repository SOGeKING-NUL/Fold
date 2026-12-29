"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import Link from "next/link";
import * as Dialog from "@radix-ui/react-dialog";
import { motion } from "framer-motion";
import { FileUp, X } from "lucide-react";
import {
  CATEGORIES,
  commitStatement,
  getAccounts,
  previewStatement,
  type Account,
  type StatementPreview,
  type StatementRow,
} from "@/lib/api";
import { capitalize, formatINR } from "@/lib/format";
import { MAX_UPLOAD_BYTES } from "@/lib/upload";
import { FIELD, PRIMARY, SECONDARY } from "./styles";

interface Props {
  auth: () => Promise<string>;
  onImported: () => void;
}

export default function ImportDialog({ auth, onImported }: Props) {
  const [origin, setOrigin] = useState("50% 50%");
  // While rows are under review a stray click outside must not throw the work away.
  const keepRef = useRef(false);

  return (
    <Dialog.Root>
      <Dialog.Trigger
        className={`${PRIMARY} flex-auto sm:flex-none`}
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          setOrigin(`${box.x + box.width / 2}px ${box.y + box.height / 2}px`);
        }}
      >
        <FileUp aria-hidden className="size-4" />
        Import statement
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-ink/75 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <Dialog.Content
          aria-describedby={undefined}
          onInteractOutside={(e) => keepRef.current && e.preventDefault()}
          onEscapeKeyDown={(e) => keepRef.current && e.preventDefault()}
          style={{ transformOrigin: origin, pointerEvents: "none" }}
          className="fixed inset-0 z-[60] grid place-items-center p-3 data-[state=closed]:animate-out data-[state=closed]:duration-150 data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-90 data-[state=open]:animate-in data-[state=open]:duration-250 data-[state=open]:fade-in-0 data-[state=open]:zoom-in-90 motion-reduce:animate-none!"
        >
          <Panel auth={auth} onImported={onImported} keepRef={keepRef} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

type Row = StatementRow & { ticked: boolean };

function Panel({ auth, onImported, keepRef }: Props & { keepRef: RefObject<boolean> }) {
  const [step, setStep] = useState<"pick" | "reading" | "review" | "done">("pick");
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [accountId, setAccountId] = useState<number>();
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<{ at: "file" | "password" | "form"; text: string } | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [skipped, setSkipped] = useState<StatementPreview["skipped_lines"]>([]);
  const [saving, setSaving] = useState(false);
  const [added, setAdded] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      keepRef.current = false;
    };
  }, [keepRef]);

  useEffect(() => {
    let stale = false;
    auth()
      .then(getAccounts)
      .then((list) => {
        if (stale) return;
        setAccounts(list);
        setAccountId((list.find((a) => a.is_default) ?? list[0])?.id);
      })
      .catch((e) => !stale && setError({ at: "form", text: `Could not load your accounts. ${e.message}` }));
    return () => {
      stale = true;
    };
  }, [auth, attempt]);

  useEffect(() => {
    keepRef.current = step === "review";
    if (step === "review") heading.current?.focus();
  }, [step, keepRef]);

  function choose(next: File | undefined) {
    if (!next || step === "reading") return;
    setFile(null);
    if (next.type !== "application/pdf" && !/\.pdf$/i.test(next.name)) {
      return setError({ at: "file", text: "That is not a PDF. Download the statement from your bank as a PDF." });
    }
    if (next.size > MAX_UPLOAD_BYTES) {
      return setError({ at: "file", text: "That file is over 4 MB. Try a shorter date range." });
    }
    setError(null);
    setFile(next);
  }

  async function read(event: React.FormEvent) {
    event.preventDefault();
    if (!file) return setError({ at: "file", text: "Choose a PDF first." });
    setError(null);
    setStep("reading");
    try {
      const preview = await previewStatement(file, password, await auth());
      if (!alive.current) return;
      setSkipped(preview.skipped_lines);
      setRows(preview.rows.map((row) => ({ ...row, ticked: !row.duplicate })));
      if (!preview.rows.length) {
        setStep("pick");
        return setError({ at: "file", text: "Found no transactions in this PDF." });
      }
      setStep("review");
    } catch (e) {
      if (!alive.current) return;
      const text = e instanceof Error ? e.message : "Could not read that file.";
      setStep("pick");
      setError({ at: /password/i.test(text) ? "password" : "form", text });
    }
  }

  const ticked = rows.filter((row) => row.ticked);
  const total = (type: StatementRow["type"]) =>
    ticked.reduce((sum, row) => (row.type === type ? sum + row.amount_minor : sum), 0);
  const change = (index: number, patch: Partial<Row>) =>
    setRows((all) => all.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  async function commit() {
    setError(null);
    setSaving(true);
    try {
      const chosen = ticked.map(({ date, description, amount_minor, type, category, duplicate }) => ({
        date,
        description,
        amount_minor,
        type,
        category,
        duplicate,
      }));
      const { imported } = await commitStatement(accountId!, chosen, await auth());
      onImported();
      setAdded(imported);
      setStep("done");
    } catch (e) {
      setError({ at: "form", text: e instanceof Error ? e.message : "Could not add them. Try again." });
    }
    setSaving(false);
  }

  const title = step === "review" ? "Check what we read" : step === "done" ? "Done" : "Import a bank statement";
  const reading = step === "reading";

  return (
    <motion.div
      layout
      transition={{ layout: { duration: 0.28, ease: [0.22, 1, 0.36, 1] } }}
      style={{ borderRadius: 24 }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => e.preventDefault()}
      className={`pointer-events-auto flex max-h-[calc(100dvh-1.5rem)] w-full flex-col overflow-hidden border border-night-line bg-night-raised text-cream shadow-2xl ${
        step === "review" ? "max-w-3xl" : "max-w-md"
      }`}
    >
      <motion.div layout="position" className="flex items-center justify-between gap-3 px-5 pt-4">
        <Dialog.Title asChild>
          <h2 ref={heading} tabIndex={-1} className="text-xl font-bold outline-none">
            {title}
          </h2>
        </Dialog.Title>
        <Dialog.Close aria-label="Close" className="order-last grid size-10 cursor-pointer place-items-center rounded-full hover:bg-night">
          <X aria-hidden className="size-5" />
        </Dialog.Close>
      </motion.div>

      {(step === "pick" || reading) && (
        <motion.div layout="position" className="overflow-y-auto p-5 pt-3">
          {accounts?.length === 0 ? (
            <div className="space-y-4">
              <p>Add an account first, so the entries have somewhere to live.</p>
              <Link href="/accounts" className={PRIMARY}>
                Go to accounts
              </Link>
            </div>
          ) : (
            <form onSubmit={read} className="space-y-4">
              <label
                onDrop={(e) => {
                  e.preventDefault();
                  choose(e.dataTransfer.files[0]);
                }}
                className="block cursor-pointer rounded-2xl border-2 border-dashed border-night-line px-4 py-6 text-center hover:border-mustard focus-within:border-mustard focus-within:bg-night"
              >
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  disabled={reading}
                  onChange={(e) => {
                    choose(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                  className="sr-only"
                />
                <FileUp aria-hidden className="mx-auto mb-2 size-6 text-mustard" />
                <span className="block break-all font-semibold">{file ? file.name : "Choose a PDF or drop it here"}</span>
                <span className="text-sm text-cream-soft">
                  {file ? "Click to pick another" : "Up to 4 MB"}
                </span>
              </label>
              {error?.at === "file" && <Problem text={error.text} />}
              {error?.at === "file" && skipped.length > 0 && <Skipped lines={skipped} />}
              <label className="block text-sm text-cream-soft">
                PDF password, if it has one
                <input
                  type="password"
                  autoComplete="off"
                  value={password}
                  disabled={reading}
                  aria-invalid={error?.at === "password"}
                  onChange={(e) => setPassword(e.target.value)}
                  className={FIELD}
                />
                <span className="mt-1 block">Many banks lock the PDF, often with your birth date or phone number.</span>
              </label>
              {error?.at === "password" && <Problem text={error.text} />}
              <label className="block text-sm text-cream-soft">
                Which account is it for?
                <select
                  value={accountId ?? ""}
                  disabled={reading || !accounts}
                  onChange={(e) => setAccountId(Number(e.target.value))}
                  className={FIELD}
                >
                  {!accounts && <option value="">Loading accounts…</option>}
                  {accounts?.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                      {a.account_number_last4 ? ` ••${a.account_number_last4}` : ""}
                    </option>
                  ))}
                </select>
              </label>
              {error?.at === "form" && <Problem text={error.text} />}
              {error?.at === "form" && !accounts && (
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setAttempt((n) => n + 1);
                  }}
                  className={SECONDARY}
                >
                  Try again
                </button>
              )}
              {reading ? (
                <div role="progressbar" aria-label="Reading your statement" className="space-y-2">
                  <div className="h-2 overflow-hidden rounded-full bg-night">
                    <motion.div
                      className="h-full w-1/3 rounded-full bg-mustard"
                      animate={{ x: ["-100%", "300%"] }}
                      transition={{ duration: 1.3, ease: "easeInOut", repeat: Infinity }}
                    />
                  </div>
                  <p className="text-center text-sm text-cream-soft">Reading your statement. Long ones take a while.</p>
                </div>
              ) : (
                <button type="submit" disabled={!accountId} className={`${PRIMARY} w-full`}>
                  Read statement
                </button>
              )}
            </form>
          )}
        </motion.div>
      )}

      {step === "review" && (
        <motion.div layout="position" className="flex min-h-0 flex-col">
          <label className="flex h-11 cursor-pointer items-center gap-2 border-b border-night-line px-3 text-sm text-cream-soft">
            <span className="grid size-10 place-items-center">
              <input
                type="checkbox"
                checked={ticked.length === rows.length}
                ref={(box) => {
                  if (box) box.indeterminate = ticked.length > 0 && ticked.length < rows.length;
                }}
                onChange={(e) => setRows((all) => all.map((row) => ({ ...row, ticked: e.target.checked })))}
                className="size-5 accent-mustard"
              />
            </span>
            Tick all {rows.length}
          </label>
          <div className="min-h-0 overflow-y-auto">
            <ul>
              {rows.map((row, i) => (
                <li
                  key={i}
                  className="grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-x-2 border-b border-night-line px-3 py-2 sm:grid-cols-[2.5rem_minmax(0,1fr)_9.5rem_6.5rem]"
                >
                  <label className="row-span-3 grid size-10 sm:row-span-2 cursor-pointer place-items-center">
                    <input
                      type="checkbox"
                      checked={row.ticked}
                      onChange={(e) => change(i, { ticked: e.target.checked })}
                      aria-label={`Add ${row.description}, ${formatINR(row.amount_minor)}`}
                      className="size-5 accent-mustard"
                    />
                  </label>
                  <p
                    className={`col-start-2 col-end-4 row-start-1 truncate sm:col-end-3 ${row.ticked ? "" : "opacity-60"}`}
                    title={row.description}
                  >
                    {row.description}
                  </p>
                  <p className="col-start-2 row-start-3 text-sm text-cream-soft sm:row-start-2">
                    <span className={`whitespace-nowrap ${row.ticked ? "" : "opacity-60"}`}>
                      {new Date(`${row.date}T00:00:00Z`).toLocaleDateString("en-IN", {
                        timeZone: "UTC",
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })}
                    </span>
                    {row.duplicate && <span className="block whitespace-nowrap text-mustard sm:ml-2 sm:inline">already there</span>}
                  </p>
                  <select
                    value={row.category}
                    onChange={(e) => change(i, { category: e.target.value })}
                    aria-label={`Category for ${row.description}`}
                    className={`${FIELD} col-start-3 row-span-2 row-start-2 h-10! w-36! text-sm sm:row-start-1 sm:w-full! sm:text-base`}
                  >
                    {!(CATEGORIES as readonly string[]).includes(row.category) && (
                      <option value={row.category}>{capitalize(row.category) || "None"}</option>
                    )}
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {capitalize(c)}
                      </option>
                    ))}
                  </select>
                  <p
                    className={`tnum col-start-2 row-start-2 font-mono text-sm sm:col-start-4 sm:row-span-2 sm:row-start-1 sm:text-right ${
                      row.type === "income" ? "text-leaf-lift" : ""
                    } ${row.ticked ? "" : "opacity-60"}`}
                  >
                    {row.type === "income" && "+"}
                    {formatINR(row.amount_minor)}
                  </p>
                </li>
              ))}
            </ul>
            {skipped.length > 0 && (
              <div className="px-5 py-2">
                <Skipped lines={skipped} />
              </div>
            )}
          </div>
          <div className="space-y-2 border-t border-night-line p-4">
            <p aria-live="polite" className="tnum text-sm text-cream-soft">
              {ticked.length} of {rows.length} ticked · spent {formatINR(total("expense"))} ·{" "}
              <span className="text-leaf-lift">received {formatINR(total("income"))}</span>
            </p>
            {error && <Problem text={error.text} />}
            <div className="flex justify-between gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  setError(null);
                  setSkipped([]);
                  setStep("pick");
                }}
                className={SECONDARY}
              >
                Back
              </button>
              <button type="button" disabled={saving || !ticked.length} onClick={commit} className={PRIMARY}>
                {saving ? "Adding…" : `Add ${ticked.length} ${ticked.length === 1 ? "entry" : "entries"}`}
              </button>
            </div>
          </div>
        </motion.div>
      )}

      {step === "done" && (
        <motion.div layout="position" className="space-y-4 p-5 pt-3">
          <p role="status">
            Added {added} {added === 1 ? "entry" : "entries"}. Your account balance was not changed.
          </p>
          <Dialog.Close autoFocus className={`${PRIMARY} w-full`}>
            Back to transactions
          </Dialog.Close>
        </motion.div>
      )}
    </motion.div>
  );
}

function Problem({ text }: { text: string }) {
  return (
    <p role="alert" className="text-sm text-tomato-lift">
      {text}
    </p>
  );
}

function Skipped({ lines }: { lines: string[] }) {
  return (
    <details className="text-sm text-cream-soft">
      <summary className="flex min-h-10 cursor-pointer items-center">
        {lines.length} {lines.length === 1 ? "line" : "lines"} we could not read. Add them by hand if they matter.
      </summary>
      <ul className="max-h-40 space-y-1 overflow-y-auto pb-2 font-mono text-xs">
        {lines.map((line, i) => (
          <li key={i} className="break-all">
            {line}
          </li>
        ))}
      </ul>
    </details>
  );
}
