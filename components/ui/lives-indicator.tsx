import * as React from "react"
import { Heart } from "lucide-react"
import { cn } from "@/lib/utils"

export interface LivesIndicatorProps {
  remaining: number
  max: number
  unitLabel?: string
  ariaLabel?: string
  className?: string
}

export function LivesIndicator({
  remaining,
  max,
  unitLabel = "Can",
  ariaLabel,
  className,
}: LivesIndicatorProps) {
  const safeMax = Math.max(0, Math.floor(max))
  const safeRemaining = Math.min(safeMax, Math.max(0, Math.floor(remaining)))
  const label = ariaLabel ?? `${safeMax} candan ${safeRemaining} kaldı`

  return (
    <div
      role="img"
      aria-label={label}
      className={cn(
        "inline-flex items-center gap-2.5 rounded-full border border-slate-700/60 bg-slate-900/70 px-3.5 py-1.5 shadow-lg backdrop-blur-md",
        className
      )}
    >
      <div aria-hidden="true" className="flex items-center gap-1.5">
        {Array.from({ length: safeMax }, (_, index) => {
          const active = index < safeRemaining
          return (
            <span
              key={index}
              data-life-state={active ? "active" : "lost"}
              className="relative inline-flex h-4 w-4 items-center justify-center"
            >
              <Heart
                aria-hidden="true"
                className={cn(
                  "h-4 w-4 transition-colors",
                  active
                    ? "fill-rose-500 text-rose-500 drop-shadow-[0_0_6px_rgba(244,63,94,0.45)]"
                    : "text-slate-500"
                )}
              />
              {!active && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute h-[1.5px] w-4 rotate-45 rounded-full bg-slate-400"
                />
              )}
            </span>
          )
        })}
      </div>
      <span
        aria-hidden="true"
        className="border-l border-slate-700/60 pl-2 font-mono text-xs font-semibold tracking-tight text-white"
      >
        {safeRemaining}/{safeMax} {unitLabel}
      </span>
    </div>
  )
}
