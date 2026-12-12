import Link from "next/link"
import { cn } from "@/lib/utils"

export interface HomeLinkProps {
  variant?: "pill" | "inline"
  native?: boolean
  className?: string
}

const variantClasses = {
  pill: "inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/35 px-3 py-1.5 text-xs text-slate-200 hover:text-white transition-colors",
  inline: "inline-flex items-center gap-1.5 hover:text-white transition-colors",
} as const

export function HomeLink({ variant = "pill", native = false, className }: HomeLinkProps) {
  const classes = cn(variantClasses[variant], className)
  const content = (
    <>
      {variant === "pill" ? (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="h-3.5 w-3.5">
          <path
            d="M15 18l-6-6 6-6"
            stroke="currentColor"
            strokeWidth="2"
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="h-4 w-4 fill-current">
          <path d="M12 3L2 12h3v8h6v-6h2v6h6v-8h3L12 3z" />
        </svg>
      )}
      Ana Sayfa
    </>
  )

  if (native) {
    return (
      // eslint-disable-next-line @next/next/no-html-link-for-pages
      <a href="/" className={classes}>
        {content}
      </a>
    )
  }

  return (
    <Link href="/" className={classes}>
      {content}
    </Link>
  )
}
