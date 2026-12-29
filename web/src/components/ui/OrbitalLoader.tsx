"use client"

import { useEffect, useState } from "react"
import { motion, useReducedMotion } from "framer-motion"
import { Receipt } from "@/components/landing/Receipt"

/**
 * A till receipt printing. Without `steps` it is a small looping spinner,
 * with `steps` it prints them one by one and waits on the last.
 */
export function OrbitalLoader({ message, steps }: { message?: string; steps?: string[] }) {
  const still = useReducedMotion()
  const [printed, setPrinted] = useState(1)
  const count = steps?.length ?? 0

  useEffect(() => {
    if (count === 0) return
    const timer = setInterval(() => setPrinted((n) => Math.min(n + 1, count)), 2200)
    return () => clearInterval(timer)
  }, [count])

  if (steps) {
    return (
      <div role="status" className="flex justify-center">
        <Receipt className="w-full! max-w-sm">
          {steps.slice(0, printed).map((step, i) => (
            <motion.div
              key={step}
              initial={still ? false : { clipPath: "inset(0 100% 0 0)" }}
              animate={{ clipPath: "inset(0 0% 0 0)" }}
              transition={{ duration: 0.35, ease: "linear" }}
              className="flex justify-between gap-3 py-1 text-[13px]"
            >
              <span>{step}</span>
              <span className="text-ink-soft">{i < printed - 1 ? "done" : "…"}</span>
            </motion.div>
          ))}
        </Receipt>
      </div>
    )
  }

  return (
    <div role="status" className="flex flex-col items-center gap-3">
      <div className="drop-shadow-[0_2px_8px_rgba(0,0,0,0.25)]">
        <Receipt className="flex w-20! flex-col gap-2 px-3!">
          {[1, 0.65, 0.85].map((width, i) => (
            <motion.span
              key={i}
              className="h-1.5 origin-left bg-ink"
              style={{ width: `${width * 100}%` }}
              animate={still ? undefined : { scaleX: [0, 1, 1, 0] }}
              transition={{ duration: 1.5, times: [0, 0.3, 0.9, 1], delay: i * 0.18, repeat: Infinity }}
            />
          ))}
        </Receipt>
      </div>
      {message ? <p className="text-sm font-medium">{message}</p> : <span className="sr-only">Loading</span>}
    </div>
  )
}
