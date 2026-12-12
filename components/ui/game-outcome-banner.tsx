import * as React from "react"
import { cn } from "@/lib/utils"
import { StatusIndicator, getStatusMeta } from "@/components/ui/status-indicator"
import { StatusMessage } from "@/components/ui/status-message"

export interface GameOutcomeBannerProps {
  outcome: "win" | "loss"
  answer: string
  badgeLabel?: string
  className?: string
}

export function GameOutcomeBanner({
  outcome,
  answer,
  badgeLabel,
  className,
}: GameOutcomeBannerProps) {
  const isWin = outcome === "win"
  const meta = getStatusMeta(outcome)

  return (
    <StatusMessage
      variant="status"
      className={cn(
        "flex flex-col items-center gap-1.5 rounded-xl border-2 px-4 py-3 text-center",
        meta.borderClass,
        isWin ? "bg-emerald-950/60 text-emerald-50" : "bg-red-950/60 text-red-50",
        className
      )}
    >
      <StatusIndicator status={outcome} label={badgeLabel} variant="pill" size="sm" />
      <span className="text-lg font-bold text-white">{answer}</span>
    </StatusMessage>
  )
}
