"use client"

import { usePathname } from "next/navigation"

// Temporary: delete this file and its tag in layout.tsx once the hosted backend is back.
export function BackendNotice() {
  const pathname = usePathname()
  if (pathname === "/" || /^\/(login|sign-up)(\/|$)/.test(pathname)) return null

  return (
    <>
      <div className="h-10 shrink-0 sm:h-8" />
      <p className="fixed inset-x-0 top-16 z-40 flex h-10 items-center justify-center border-b border-night-line bg-night-raised px-4 text-center text-xs leading-4 text-cream-soft sm:h-8">
        <span>
          The hosted backend is down right now, so saving and reports won&apos;t work.{" "}
          <a
            href="https://github.com/SOGeKING-NUL/Fold"
            target="_blank"
            rel="noopener noreferrer"
            className="text-cream underline underline-offset-2"
          >
            Source on GitHub
          </a>
          .
        </span>
      </p>
    </>
  )
}
