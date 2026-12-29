"use client";

import { useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { CATEGORIES, type Transaction, type TransactionPatch } from "@/lib/api";
import { capitalize } from "@/lib/format";
import { istDay, paiseToInput, parseRupees, withIstDay } from "./logic";
import { FIELD, PRIMARY, SECONDARY } from "./styles";

interface Props {
  tx: Transaction;
  onSave: (patch: TransactionPatch) => Promise<void>;
  onClose: () => void;
  onDelete: () => void;
}

export default function EditForm({ tx, onSave, onClose, onDelete }: Props) {
  const reduced = useReducedMotion();
  // Transfers and opening balances move money between accounts, so only the wording and date can change.
  const full = tx.type === "expense" || tx.type === "income";
  const [description, setDescription] = useState(tx.description ?? "");
  const [category, setCategory] = useState(tx.category ?? "");
  const [amount, setAmount] = useState(paiseToInput(tx.amount));
  const [day, setDay] = useState(istDay(tx.occurred_at));
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const patch: TransactionPatch = {};
    if (description.trim() !== (tx.description ?? "")) {
      if (!description.trim()) return setError("Add a description.");
      patch.description = description.trim();
    }
    if (full) {
      const paise = parseRupees(amount);
      if (paise === null) return setError("Enter an amount above zero, with at most two decimals.");
      if (paise !== tx.amount) patch.amount_minor = paise;
      if (category !== (tx.category ?? "")) patch.category = category;
    }
    if (!day) return setError("Pick a date.");
    if (day !== istDay(tx.occurred_at)) patch.occurred_at = withIstDay(tx.occurred_at, day);
    if (!Object.keys(patch).length) return onClose();

    setError("");
    setSaving(true);
    try {
      await onSave(patch);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save. Try again.");
      setSaving(false);
    }
  }

  return (
    <motion.form
      onSubmit={submit}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
      aria-label={`Edit ${tx.description}`}
      initial={reduced ? { opacity: 0 } : { opacity: 0, clipPath: "inset(0% 0% 100% 0%)" }}
      animate={reduced ? { opacity: 1 } : { opacity: 1, clipPath: "inset(-4% -4% -4% -4%)" }}
      transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
      className="grid grid-cols-2 gap-3 px-3 pb-4 pt-1 md:grid-cols-3"
      noValidate
    >
      <label className="col-span-full text-sm text-cream-soft">
        Description
        <input
          autoFocus={window.matchMedia("(pointer: fine)").matches}
           value={description} onChange={(e) => setDescription(e.target.value)} className={FIELD} />
      </label>
      {full && (
        <>
          <label className="text-sm text-cream-soft">
            Amount (₹)
            <input
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className={`${FIELD} tnum font-mono`}
            />
          </label>
          <label className="text-sm text-cream-soft">
            Category
            <select value={category} onChange={(e) => setCategory(e.target.value)} className={FIELD}>
              {!(CATEGORIES as readonly string[]).includes(tx.category ?? "") && (
                <option value={tx.category ?? ""}>{capitalize(tx.category) || "None"}</option>
              )}
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {capitalize(c)}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      <label className="col-span-2 text-sm text-cream-soft md:col-span-1">
        Date
        <input type="date" max="9999-12-31" value={day} onChange={(e) => setDay(e.target.value)} className={FIELD} />
      </label>
      {error && (
        <p role="alert" className="col-span-full text-sm text-tomato-lift">
          {error}
        </p>
      )}
      <div className="col-span-full flex flex-wrap items-center gap-2">
        <button type="submit" disabled={saving} className={PRIMARY}>
          {saving ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={onClose} className={SECONDARY}>
          Cancel
        </button>
        <button type="button" onClick={onDelete} disabled={saving} className={`${SECONDARY} ml-auto text-tomato-lift!`}>
          Delete
        </button>
      </div>
    </motion.form>
  );
}
