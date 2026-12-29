import Link from "next/link"
import { Wordmark } from "./Navbar"

const LINKS = [
  { label: "How it works", href: "/#print" },
  { label: "FAQ", href: "/#faq" },
  { label: "GitHub", href: "https://github.com/SOGeKING-NUL/Fold" },
]

export function Footer() {
  return (
    <footer className="w-full overflow-hidden bg-paper text-ink">
      <div className="mx-auto flex max-w-7xl flex-col-reverse gap-6 px-5 pt-14 sm:px-8 md:flex-row md:items-baseline md:justify-between">
        <p className="text-ink-soft">An independent project. Not affiliated with fold.money.</p>
        <ul className="flex flex-wrap gap-x-8 gap-y-2 text-lg font-semibold">
          {LINKS.map((link) => (
            <li key={link.href}>
              <Link href={link.href} className="underline-offset-4 hover:underline">
                {link.label}
              </Link>
            </li>
          ))}
        </ul>
      </div>
      <div aria-hidden className="mt-8 flex select-none justify-center">
        {/* The negative margin pushes the baseline past the edge, so the page crops the word. */}
        <Wordmark className="-mb-[0.2em] text-[33vw] leading-[0.8]!" />
      </div>
    </footer>
  )
}
