"use client"

import { usePathname } from "next/navigation"
import { useMotionValue } from "framer-motion"
import { ArtDefs, Waves } from "@/components/art"
import { PaperBoat } from "@/components/landing/PaperBoat"

/**
 * Behind and below every signed-in page: Hokusai's Great Wave recoloured for night, and a strip of
 * sea that stays at the bottom of the screen, with the landing page's boat still sailing on it.
 */
export function AppSea() {
  const folded = useMotionValue(1)
  const pathname = usePathname()
  if (!/^\/(chat|accounts|reports|transactions)(\/|$)/.test(pathname)) return null

  return (
    <>
      <ArtDefs />
      <picture className="pointer-events-none fixed inset-x-0 bottom-0 top-16 -z-1 select-none">
        <source media="(max-width: 767px)" srcSet="/art/great-wave-phone.webp" />
        <img src="/art/great-wave.webp" alt="" className="size-full object-cover object-[50%_18%]" />
      </picture>
      <div aria-hidden className="pointer-events-none fixed inset-x-0 bottom-0 z-20 h-12">
        <div className="sea-boat absolute -top-8 right-[6vw] size-14 sm:-top-12 sm:size-20">
          <PaperBoat progress={folded} className="size-full" />
        </div>
        <Waves className="absolute inset-x-0 -bottom-1 h-13 w-full text-sea [&>path]:[stroke-width:3] [&>path:nth-child(n+2)]:stroke-foam" />
      </div>
    </>
  )
}
