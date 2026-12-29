"use client";

import { useState, type RefObject } from "react";
import { useAuth } from "@clerk/nextjs";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { createAccount, deleteAccount, updateAccount, type Account, type AccountUpsertRequest } from "@/lib/api";
import { paiseToInput, parseRupees } from "@/components/transactions/logic";
import { HoldToDelete } from "./HoldToDelete";

const field =
  "w-full px-4 py-3 bg-night border border-night-line rounded-xl text-cream placeholder-cream-soft/60 focus:outline-none focus:border-mustard focus:ring-1 focus:ring-mustard transition-all";
const label = "block text-sm font-medium text-cream-soft mb-2";

export function AccountForm({
  initialData,
  userRef,
  returnFocus,
  onClose,
  onSaved,
  onDeleted,
}: {
  initialData: Account | null;
  userRef: string;
  /** Focused when the dialog closes. */
  returnFocus: RefObject<HTMLElement | null>;
  onClose: () => void;
  onSaved: () => void;
  onDeleted: () => void;
}) {
  const { getToken } = useAuth();
  const [busy, setBusy] = useState<"save" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);
  // A credit card is entered as what you owe, and stored as a negative balance.
  const [initialAmount] = useState(() => {
    if (!initialData) return "0";
    const { balance, account_type } = initialData;
    return paiseToInput(account_type === "credit" ? Math.max(0, -balance) : balance);
  });
  const [form, setForm] = useState({
    name: initialData?.name ?? "",
    account_type: (initialData?.account_type ?? "bank") as AccountUpsertRequest["account_type"],
    institution_name: initialData?.institution_name ?? "",
    account_number_last4: initialData?.account_number_last4 ?? "",
    amount: initialAmount,
  });
  const credit = form.account_type === "credit";

  /** Paise, signed. An untouched field keeps the stored balance, even one the field cannot express. */
  const balancePaise = () => {
    if (initialData && form.amount === initialAmount && form.account_type === initialData.account_type) {
      return initialData.balance;
    }
    const paise = form.amount.trim() && Number(form.amount) === 0 ? 0 : parseRupees(form.amount);
    return paise === null ? null : credit ? 0 - paise : paise;
  };

  const run = async (kind: "save" | "delete", action: (token: string) => Promise<unknown>, done: () => void) => {
    setBusy(kind);
    setError(null);
    try {
      const token = (await getToken()) ?? "";
      await action(token);
      done();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Try again.");
      setBusy(null);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const paise = balancePaise();
    if (paise === null) return setError("Enter an amount like 1,234.50.");
    const { name, account_type } = form;
    const institution_name = form.institution_name || null;
    const account_number_last4 = form.account_number_last4 || null;

    run(
      "save",
      (token) =>
        initialData
          ? updateAccount(userRef, initialData.name, { name, account_type, institution_name, account_number_last4, balance: paise }, token)
          : createAccount(
              {
                user_ref: userRef,
                name,
                account_type,
                institution_name: institution_name ?? undefined,
                account_number_last4: account_number_last4 ?? undefined,
                opening_balance: paise / 100,
              },
              token,
            ),
      onSaved,
    );
  };

  return (
    <Dialog.Root open onOpenChange={(open) => !open && !busy && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-night/90" />
        <Dialog.Content
          aria-describedby={undefined}
          onInteractOutside={(e) => e.preventDefault()}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            returnFocus.current?.focus();
          }}
          className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-2xl max-h-[90vh] -translate-x-1/2 -translate-y-1/2 overflow-y-auto bg-night-raised border border-night-line rounded-2xl shadow-2xl animate-in fade-in zoom-in-95 duration-200 motion-reduce:animate-none"
        >
          <div className="sticky top-0 z-10 bg-night-raised border-b border-night-line p-6 flex justify-between items-center">
            <Dialog.Title className="text-2xl font-bold text-cream">
              {initialData ? "Edit Account" : "Add New Account"}
            </Dialog.Title>
            <Dialog.Close aria-label="Close" className="p-2 hover:bg-cream/10 rounded-lg transition-colors cursor-pointer">
              <X className="size-6 text-cream-soft" />
            </Dialog.Close>
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-5">
            <label className="block">
              <span className={label}>
                Account Name <span className="text-tomato-lift">*</span>
              </span>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. HDFC Savings, Cash Wallet"
                className={field}
              />
            </label>

            <label className="block">
              <span className={label}>
                Account Type <span className="text-tomato-lift">*</span>
              </span>
              <select
                required
                value={form.account_type}
                onChange={(e) => setForm({ ...form, account_type: e.target.value as AccountUpsertRequest["account_type"] })}
                className={`${field} [&>option]:bg-night-raised [&>option]:text-cream`}
              >
                <option value="bank">Bank Account</option>
                <option value="credit">Credit Card</option>
                <option value="cash">Cash</option>
              </select>
            </label>

            {form.account_type !== "cash" && (
              <>
                <label className="block">
                  <span className={label}>Institution Name</span>
                  <input
                    type="text"
                    value={form.institution_name}
                    onChange={(e) => setForm({ ...form, institution_name: e.target.value })}
                    placeholder="e.g. HDFC Bank, ICICI Bank"
                    className={field}
                  />
                </label>

                <label className="block">
                  <span className={label}>Last 4 Digits of Account/Card Number</span>
                  <input
                    type="text"
                    maxLength={4}
                    value={form.account_number_last4}
                    onChange={(e) => setForm({ ...form, account_number_last4: e.target.value.replace(/\D/g, "") })}
                    placeholder="1234"
                    className={field}
                  />
                </label>
              </>
            )}

            <label className="block">
              <span className={label}>
                {credit ? "Amount you owe (₹)" : "Balance (₹)"} <span className="text-tomato-lift">*</span>
              </span>
              <input
                type="text"
                inputMode="decimal"
                required
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
                placeholder="0.00"
                className={field}
              />
            </label>

            {error && (
              <p role="alert" className="text-sm text-tomato-lift">
                {error}
              </p>
            )}

            <div className="pt-4">
              {initialData && (
                <p className="mb-3 text-sm text-cream-soft">
                  Its transactions stay in your history. UPI apps linked to it are unlinked.
                </p>
              )}
              <div className="flex flex-wrap gap-3">
                {initialData && (
                  <HoldToDelete
                    busy={busy === "delete"}
                    onConfirm={() => run("delete", (token) => deleteAccount(userRef, initialData.name, token), onDeleted)}
                  />
                )}
                <div className="ml-auto flex gap-3">
                  <button
                    type="button"
                    onClick={onClose}
                    disabled={!!busy}
                    className="px-5 py-3 bg-cream/10 hover:bg-cream/15 text-cream rounded-xl font-medium transition-colors cursor-pointer border border-night-line disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!!busy}
                    className="px-5 py-3 bg-mustard hover:bg-mustard/90 text-ink rounded-xl font-medium transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {busy === "save" ? "Saving..." : initialData ? "Update Account" : "Create Account"}
                  </button>
                </div>
              </div>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
