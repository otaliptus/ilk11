import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

export interface PageShellProps {
  header?: ReactNode
  footer?: ReactNode
  overlay?: ReactNode
  dialogs?: ReactNode
  children: ReactNode
  className?: string
  mainClassName?: string
  mainId?: string
}

export function PageShell({
  header,
  footer,
  overlay,
  dialogs,
  children,
  className,
  mainClassName,
  mainId = "main-content",
}: PageShellProps) {
  return (
    <div className={cn("min-h-screen gradient-dark text-white flex flex-col", className)}>
      {overlay}
      {header}
      <main
        id={mainId}
        tabIndex={-1}
        className={cn("flex-1 flex flex-col focus:outline-none scroll-mt-14", mainClassName)}
      >
        {children}
      </main>
      {footer}
      {dialogs}
    </div>
  )
}
