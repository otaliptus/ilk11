import * as React from "react"
import { cn } from "@/lib/utils"
import { StatusIndicator } from "@/components/ui/status-indicator"

export type MeterBarStatus = "normal" | "overflow" | "urgent"

export interface MeterBarProps {
  value: number
  min?: number
  max: number
  label: string
  valueText?: string
  status?: MeterBarStatus
  warningLabel?: string
  showWarningPill?: boolean
  trackClassName?: string
  fillClassName?: string
  className?: string
}

const TRACK_STATUS_CLASSES: Record<MeterBarStatus, string> = {
  normal: "border-solid border-white/10 bg-slate-700/60",
  overflow: "border-dashed border-amber-300/80 bg-amber-950/40",
  urgent: "border-dashed border-red-300/80 bg-red-950/40",
}

const FILL_STATUS_CLASSES: Record<MeterBarStatus, string> = {
  normal: "bg-cyan-400",
  overflow: "bg-amber-400",
  urgent: "bg-red-500",
}

export function MeterBar({
  value,
  min = 0,
  max,
  label,
  valueText,
  status = "normal",
  warningLabel,
  showWarningPill = true,
  trackClassName,
  fillClassName,
  className,
}: MeterBarProps) {
  const safeMax = Math.max(min, max)
  const clampedValue = Math.min(safeMax, Math.max(min, value))
  const span = safeMax - min
  const percentage = span > 0 ? Math.min(100, Math.max(0, ((value - min) / span) * 100)) : 0
  const hasWarning = status === "overflow" || status === "urgent"

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={safeMax}
        aria-valuenow={clampedValue}
        aria-valuetext={valueText}
        className={cn(
          "h-3 w-full overflow-hidden rounded-full border",
          TRACK_STATUS_CLASSES[status],
          trackClassName
        )}
      >
        <div
          className={cn(
            "h-full rounded-full transition-all",
            FILL_STATUS_CLASSES[status],
            fillClassName
          )}
          style={{ width: `${percentage}%` }}
        />
      </div>
      {hasWarning && showWarningPill && (
        <div className="flex justify-center">
          <StatusIndicator status={status} label={warningLabel} variant="pill" size="xs" />
        </div>
      )}
    </div>
  )
}
