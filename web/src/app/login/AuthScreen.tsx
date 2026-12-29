"use client"

import type { ReactNode } from "react"
import Image from "next/image"
import { MotionConfig, motion } from "framer-motion"
import { BrushBlock } from "@/components/art"
import { OrbitalLoader } from "@/components/ui/OrbitalLoader"

/** Shared by <SignIn> and <SignUp>. */
export const CLERK_PROPS = {
  routing: "path",
  forceRedirectUrl: "/reports",
  fallbackRedirectUrl: "/reports",
  fallback: <OrbitalLoader message="Getting the form…" />,
  appearance: {
    options: { socialButtonsPlacement: "top", socialButtonsVariant: "blockButton" },
    variables: {
      colorPrimary: "var(--ink)",
      colorPrimaryForeground: "var(--cream)",
      colorForeground: "var(--ink)",
      colorMutedForeground: "var(--ink-soft)",
      colorBackground: "var(--receipt)",
      colorInput: "var(--receipt)",
      colorInputForeground: "var(--ink)",
      colorNeutral: "var(--ink)",
      colorDanger: "var(--tomato)",
      fontFamily: "inherit",
      borderRadius: "0.75rem",
    },
    elements: {
      rootBox: "w-full",
      cardBox: "w-full max-w-full border-0 shadow-none",
      card: "bg-transparent shadow-none border-0 rounded-none px-6 py-2 sm:px-8",
      header: "hidden",
      socialButtonsBlockButton:
        "h-12 bg-ink shadow-none transition-transform duration-150 hover:bg-ink/90 focus:bg-ink active:scale-[0.97]",
      socialButtonsBlockButtonText: "text-base font-semibold text-cream",
      footer: "bg-none bg-transparent",
    },
  },
} as const

export function AuthScreen({
  title,
  line,
  art,
  brush,
  children,
}: {
  title: string
  line: string
  art: string
  brush: string
  children: ReactNode
}) {
  return (
    <MotionConfig reducedMotion="user">
      <main className="flex flex-1 flex-col overflow-hidden bg-paper px-5 pb-10 pt-20 text-ink sm:px-8 lg:min-h-screen lg:justify-center">
        <div className="mx-auto grid w-full max-w-6xl items-center gap-x-16 gap-y-5 lg:grid-cols-[1.1fr_1fr]">
          <div className="text-center lg:text-left">
            <h1 className="display text-[clamp(2.75rem,6vw,5.25rem)]">{title}</h1>
            <p className="mt-3 text-lg text-ink-soft lg:text-xl">{line}</p>

            <div className="relative mx-auto mt-2 w-48 sm:w-64 lg:mx-0 lg:mt-4 lg:w-[min(100%,30rem,52vh)]">
              <BrushBlock className={`absolute inset-x-[-14%] top-[38%] w-[128%] ${brush}`} />
              <motion.div
                initial={{ x: -70, rotate: -7 }}
                animate={{ x: 0, rotate: 0 }}
                transition={{ type: "spring", stiffness: 130, damping: 13 }}
                className="relative"
              >
                <Image src={art} alt="" width={1000} height={1000} priority sizes="(min-width: 1024px) 30rem, 16rem" />
              </motion.div>
            </div>
          </div>

          <div className="mx-auto grid min-h-72 w-full max-w-md content-center rounded-3xl border-2 border-ink bg-receipt">
            {children}
          </div>
        </div>
      </main>
    </MotionConfig>
  )
}
