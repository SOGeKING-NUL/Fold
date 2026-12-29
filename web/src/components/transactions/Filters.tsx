"use client";

import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { CATEGORIES, type Transaction, type TransactionFilters } from "@/lib/api";
import { capitalize } from "@/lib/format";
import { TYPE_LABELS } from "./logic";

const PILL = "h-11 min-w-0 rounded-full border border-night-line bg-night px-3 text-sm text-cream scheme-dark md:text-base";

interface Props {
  filters: TransactionFilters;
  onChange: (patch: TransactionFilters) => void;
}

export default function Filters({ filters, onChange }: Props) {
  const [text, setText] = useState(filters.q ?? "");
  const [seen, setSeen] = useState(filters.q);
  const [open, setOpen] = useState(Boolean(filters.q));
  const input = useRef<HTMLInputElement>(null);

  // The URL changed under us (clear all, a link): follow it, but never overwrite what is being typed.
  if (seen !== filters.q) {
    setSeen(filters.q);
    if ((filters.q ?? "") !== text.trim()) {
      setText(filters.q ?? "");
      setOpen(Boolean(filters.q));
    }
  }

  useEffect(() => {
    const q = text.trim() || undefined;
    if (q === filters.q) return;
    const timer = setTimeout(() => onChange({ q }), 300);
    return () => clearTimeout(timer);
  }, [text, filters.q, onChange]);

  const expand = () => {
    setOpen(true);
    // After the render that lifts `inert`.
    requestAnimationFrame(() => input.current?.focus());
  };

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement;
      const typing = target.closest("input, textarea, select, [role=dialog]");
      const shortcut = (e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing);
      if (!shortcut || target.closest("[role=dialog]")) return;
      e.preventDefault();
      expand();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const active = Object.values(filters).some(Boolean);

  return (
    <search className="flex flex-wrap items-center gap-2">
      <div
        className={`flex h-11 shrink-0 items-center overflow-hidden rounded-full border border-night-line bg-night transition-[width] duration-250 ease-(--ease-out) focus-within:border-mustard motion-reduce:transition-none ${
          open ? "w-full md:w-44" : "w-11"
        }`}
      >
        <button
          type="button"
          onClick={expand}
          aria-label="Search descriptions"
          aria-expanded={open}
          className="grid size-[42px] shrink-0 cursor-pointer place-items-center rounded-full"
        >
          <Search aria-hidden className="size-4" />
        </button>
        <input
          ref={input}
          type="search"
          inert={!open}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => !text && setOpen(false)}
          onKeyDown={(e) => {
            if (e.key !== "Escape") return;
            setText("");
            if (!text) setOpen(false);
          }}
          aria-label="Search descriptions"
          placeholder="Search ( / )"
          className={`h-full min-w-0 flex-1 bg-transparent pr-4 text-cream outline-none! transition-opacity delay-75 scheme-dark placeholder:text-cream-soft ${
            open ? "opacity-100" : "opacity-0"
          }`}
        />
      </div>
      <select
        aria-label="Category"
        value={filters.category ?? ""}
        onChange={(e) => onChange({ category: e.target.value || undefined })}
        className={`${PILL} flex-1 basis-32 md:flex-none`}
      >
        <option value="">All categories</option>
        {CATEGORIES.map((c) => (
          <option key={c} value={c}>
            {capitalize(c)}
          </option>
        ))}
      </select>
      <select
        aria-label="Type"
        value={filters.type ?? ""}
        onChange={(e) => onChange({ type: (e.target.value || undefined) as Transaction["type"] | undefined })}
        className={`${PILL} flex-1 basis-32 md:flex-none`}
      >
        <option value="">All types</option>
        {Object.entries(TYPE_LABELS).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
      {(["from", "to"] as const).map((name) => (
        <label
          key={name}
          className={`${PILL} flex flex-1 basis-[calc(50%-0.25rem)] items-center gap-1.5 px-2.5! focus-within:border-mustard md:flex-none md:gap-2 md:px-3!`}
        >
          <span className="text-xs text-cream-soft md:text-sm">{capitalize(name)}</span>
          <input
            type="date"
            value={filters[name] ?? ""}
            min={name === "to" ? filters.from : undefined}
            max={name === "from" ? filters.to : undefined}
            onChange={(e) => onChange({ [name]: e.target.value || undefined })}
            className="h-10 w-full min-w-0 flex-1 bg-transparent text-sm scheme-dark md:w-auto md:text-base"
          />
        </label>
      ))}
      {active && (
        <button
          type="button"
          onClick={() => {
            setText("");
            setOpen(false);
            onChange({ q: undefined, category: undefined, type: undefined, from: undefined, to: undefined });
          }}
          className="h-11 min-w-11 cursor-pointer px-2 text-sm font-medium text-mustard hover:underline"
        >
          Clear all
        </button>
      )}
    </search>
  );
}
