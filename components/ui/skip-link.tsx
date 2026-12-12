import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

export interface SkipLinkProps {
  href?: string
  children?: ReactNode
  className?: string
}

export function SkipLink({
  href = "#main-content",
  children = "Ana içeriğe geç",
  className,
}: SkipLinkProps) {
  return (
    <a
      href={href}
      className={cn(
        "sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:inline-flex focus:items-center focus:rounded-lg focus:border focus:border-white/20 focus:bg-slate-950 focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:ring-offset-background",
        className
      )}
    >
      {children}
    </a>
  )
}
