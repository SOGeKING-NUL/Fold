"use client";

import { useState } from "react";

interface Props<T extends string> {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (value: T) => void;
}

/** Segmented control whose pill stretches: the leading edge arrives first. */
export default function Segmented<T extends string>({ label, options, value, onChange }: Props<T>) {
  const [forward, setForward] = useState(true);
  const n = options.length;
  const at = options.findIndex(([v]) => v === value);

  return (
    <div role="group" aria-label={label} className="w-fit rounded-full border border-night-line bg-night p-1">
      <div className="relative grid auto-cols-fr grid-flow-col">
        <span
          aria-hidden
          className="absolute inset-y-0 rounded-full bg-cream motion-reduce:!transition-none"
          style={{
            left: `${(at * 100) / n}%`,
            right: `${((n - 1 - at) * 100) / n}%`,
            transition: `left ${forward ? 280 : 180}ms var(--ease-out), right ${forward ? 180 : 280}ms var(--ease-out)`,
          }}
        />
        {options.map(([v, text], i) => (
          <button
            key={v}
            type="button"
            aria-pressed={v === value}
            onClick={() => {
              setForward(i > at);
              onChange(v);
            }}
            className={`relative cursor-pointer whitespace-nowrap rounded-full px-3.5 py-1 text-sm font-semibold transition-colors duration-200 ${
              v === value ? "text-ink" : "text-cream-soft hover:text-cream"
            }`}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}
