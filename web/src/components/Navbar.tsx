"use client"

import { useEffect, useLayoutEffect, useRef, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { AnimatePresence, MotionConfig, motion } from "framer-motion"
import { Menu, X } from "lucide-react"
import { useAuth, UserButton } from "@clerk/nextjs"

const LANDING_LINKS = [
  { name: "How it works", href: "#print" },
  { name: "FAQ", href: "#faq" },
]

const APP_LINKS = [
  { name: "Reports", href: "/reports" },
  { name: "Transactions", href: "/transactions" },
  { name: "Chat", href: "/chat" },
  { name: "Accounts", href: "/accounts" },
]

export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`display inline-flex items-start ${className}`}>
      Fold
      <span aria-hidden className="ml-[0.06em] mt-[0.06em] size-[0.34em] bg-mustard [clip-path:polygon(0_0,0_100%,100%_100%)]" />
    </span>
  )
}

/** The pill's leading edge moves faster than its trailing edge, so it stretches on the way. */
function Tabs({ pathname }: { pathname: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pill, setPill] = useState<{ left: number; right: number; forward: boolean } | null>(null)

  useLayoutEffect(() => {
    const box = ref.current
    if (!box) return
    const measure = () => {
      const active = box.querySelector<HTMLElement>('[aria-current="page"]')
      if (!active) return setPill(null)
      const left = active.offsetLeft
      const right = box.offsetWidth - left - active.offsetWidth
      setPill((prev) =>
        prev?.left === left && prev.right === right ? prev : { left, right, forward: !prev || left > prev.left },
      )
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    return () => observer.disconnect()
  }, [pathname])

  return (
    <div ref={ref} className="relative hidden items-center md:flex">
      {pill && (
        <span
          aria-hidden
          className="absolute inset-y-0 rounded-full bg-cream motion-reduce:transition-none!"
          style={{
            left: pill.left,
            right: pill.right,
            transition: `left ${pill.forward ? 280 : 180}ms var(--ease-out), right ${pill.forward ? 180 : 280}ms var(--ease-out)`,
          }}
        />
      )}
      {APP_LINKS.map((link) => {
        const active = pathname.startsWith(link.href)
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={active ? "page" : undefined}
            className={`relative rounded-full px-4 py-1.5 text-[15px] font-semibold transition-colors duration-200 ${
              active ? "text-ink" : "text-cream-soft hover:text-cream"
            }`}
          >
            {link.name}
          </Link>
        )
      })}
    </div>
  )
}

export function Navbar() {
  const pathname = usePathname()
  const { isSignedIn } = useAuth()
  const [open, setOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  const landing = pathname === "/"
  const auth = /^\/(login|sign-up)(\/|$)/.test(pathname)
  const app = !landing && !auth
  const links = landing ? LANDING_LINKS : isSignedIn === false ? [] : APP_LINKS

  // Close on navigation, including the browser's back button.
  const [seenPath, setSeenPath] = useState(pathname)
  if (seenPath !== pathname) {
    setSeenPath(pathname)
    setOpen(false)
  }

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 20)
    onScroll()
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => window.removeEventListener("scroll", onScroll)
  }, [pathname])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return
      setOpen(false)
      menuRef.current?.querySelector("button")?.focus()
    }
    const onPointer = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener("keydown", onKey)
    document.addEventListener("pointerdown", onPointer)
    return () => {
      document.removeEventListener("keydown", onKey)
      document.removeEventListener("pointerdown", onPointer)
    }
  }, [open])

  // Landing colours come from --tone-bg / --tone-fg, which the page changes on scroll.
  const tone = landing
    ? `text-tone-fg border-b ${scrolled || open ? "bg-tone-bg border-tone-fg/10" : "border-transparent"}`
    : auth
      ? "text-ink"
      : "bg-night text-cream border-b border-night-line"
  const solid = landing ? "bg-tone-fg text-tone-bg" : "bg-mustard text-ink"
  const button = `rounded-full px-4 py-2 text-[15px] font-semibold whitespace-nowrap transition-transform duration-150 active:scale-[0.97] ${solid}`

  return (
    <nav aria-label="Main" className={`fixed inset-x-0 top-0 z-50 ${tone}`}>
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-5 sm:px-8">
        <Link href="/" aria-label="Fold home" className="text-[28px]">
          <Wordmark />
        </Link>

        {app && isSignedIn !== false && <Tabs pathname={pathname} />}

        {!auth && (
          <div className="flex items-center gap-2 sm:gap-4">
            {landing && (
              <>
                <div className="mr-4 hidden items-center gap-7 md:flex">
                  {LANDING_LINKS.map((link) => (
                    <Link
                      key={link.href}
                      href={link.href}
                      className="text-[15px] font-semibold underline-offset-4 hover:underline"
                    >
                      {link.name}
                    </Link>
                  ))}
                </div>
                {isSignedIn ? (
                  <Link href="/reports" className={button}>
                    Open Fold
                  </Link>
                ) : (
                  <>
                    <Link href="/login" className="hidden text-[15px] font-semibold underline-offset-4 hover:underline md:block">
                      Sign in
                    </Link>
                    <Link href="/sign-up" className={button}>
                      Start tracking
                    </Link>
                  </>
                )}
              </>
            )}

            {isSignedIn && <UserButton />}

            {links.length > 0 && (
              <div ref={menuRef} className="relative md:hidden">
                <button
                  type="button"
                  onClick={() => setOpen((v) => !v)}
                  className="-mr-2 grid size-10 cursor-pointer place-items-center rounded-full"
                  aria-label={open ? "Close menu" : "Open menu"}
                  aria-expanded={open}
                  aria-controls="mobile-nav"
                >
                  {open ? <X size={24} /> : <Menu size={24} />}
                </button>
                <MotionConfig reducedMotion="user">
                  <AnimatePresence>
                    {open && (
                      <motion.div
                        id="mobile-nav"
                        initial={{ opacity: 0, scale: 0.95 }}
                        animate={{ opacity: 1, scale: 1, transition: { duration: 0.15, ease: [0.22, 1, 0.36, 1] } }}
                        exit={{ opacity: 0, scale: 0.95, transition: { duration: 0.1 } }}
                        style={{ transformOrigin: "top right" }}
                        className={`absolute -right-2 top-12 w-60 rounded-2xl border p-2 shadow-xl ${
                          landing ? "border-tone-fg/15 bg-tone-bg text-tone-fg" : "border-night-line bg-night-raised"
                        }`}
                      >
                        {[...links, ...(landing && !isSignedIn ? [{ name: "Sign in", href: "/login" }] : [])].map((link) => {
                          const active = pathname.startsWith(link.href)
                          return (
                            <Link
                              key={link.href}
                              href={link.href}
                              onClick={() => setOpen(false)}
                              aria-current={active ? "page" : undefined}
                              className={`block rounded-xl px-4 py-3 text-lg font-semibold ${active ? "bg-cream text-ink" : ""}`}
                            >
                              {link.name}
                            </Link>
                          )
                        })}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </MotionConfig>
              </div>
            )}
          </div>
        )}
      </div>
    </nav>
  )
}
