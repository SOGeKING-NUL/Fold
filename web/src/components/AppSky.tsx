"use client"

import { type CSSProperties } from "react"
import { usePathname } from "next/navigation"
import { ArtDefs, Waves } from "@/components/art"

// The dusk behind each signed-in page: [horizon, glow].
const SKIES: Record<string, [string, string]> = {
  "/chat": ["var(--sky-amber)", "var(--sky-rose)"],
  "/accounts": ["var(--sky-rose)", "var(--peri)"],
  "/reports": ["var(--sky-teal)", "var(--peri)"],
  "/transactions": ["var(--tomato)", "var(--sky-rose)"],
}

export function AppSky() {
  const pathname = usePathname()
  const page = Object.keys(SKIES).find((path) => pathname.startsWith(path))
  if (!page) return null
  const [horizon, glow] = SKIES[page]

  return (
    <>
      <div aria-hidden className="app-sky" style={{ "--sky-horizon": horizon, "--sky-glow": glow } as CSSProperties}>
        <ArtDefs />
        <div className="app-sky-drift" />
      </div>
      {/* At the end of the page, not the screen: pages leave pb-36 for it, so nothing is read over the curls. */}
      <Waves className="absolute inset-x-0 bottom-0 -z-1 h-20 w-full text-night sm:h-24" />
    </>
  )
}
