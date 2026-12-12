import { cn } from "@/lib/utils"
import { StatusGlyph, type StatusKind } from "@/components/ui/status-indicator"

export type RoundProgressStatus = "correct" | "near" | "wrong" | "pending"

export interface RoundProgressItem {
  id?: string | number
  status: RoundProgressStatus
  points?: number
  label?: string
}

export interface RoundProgressBarProps {
  items: RoundProgressItem[]
  currentIndex?: number
  ariaLabel?: string
  className?: string
}

const SEGMENT_STYLES: Record<RoundProgressStatus, string> = {
  correct: "bg-emerald-500/90 border border-solid border-emerald-200 text-slate-950",
  near: "bg-amber-400/90 border border-dashed border-amber-100 text-slate-950",
  wrong: "bg-red-600/85 border border-dashed border-red-200 text-white",
  pending: "bg-slate-800/70 border border-dotted border-slate-500/80 text-slate-400",
}

const STATUS_TO_GLYPH: Partial<Record<RoundProgressStatus, StatusKind>> = {
  correct: "correct",
  near: "near",
  wrong: "wrong",
}

function getDefaultSegmentLabel(item: RoundProgressItem, isCurrent: boolean): string {
  if (item.label) return item.label
  if (item.status === "correct") {
    return item.points !== undefined ? `Doğru (+${item.points} puan)` : "Doğru"
  }
  if (item.status === "near") {
    return item.points !== undefined ? `Yakın (+${item.points} puan)` : "Yakın"
  }
  if (item.status === "wrong") {
    return item.points !== undefined ? `Yanlış (${item.points} puan)` : "Yanlış"
  }
  return isCurrent ? "Mevcut tur" : "Bekliyor"
}

export function RoundProgressBar({
  items,
  currentIndex,
  ariaLabel = "Tur ilerlemesi",
  className,
}: RoundProgressBarProps) {
  return (
    <ol role="list" aria-label={ariaLabel} className={cn("flex items-center gap-1.5", className)}>
      {items.map((item, index) => {
        const isCurrent = item.status === "pending" && currentIndex === index
        const glyphStatus = STATUS_TO_GLYPH[item.status]
        const summary = getDefaultSegmentLabel(item, isCurrent)

        return (
          <li
            key={item.id ?? index}
            aria-current={isCurrent ? "step" : undefined}
            className={cn(
              "flex h-5 flex-1 min-w-0 items-center justify-center rounded-md transition-colors",
              SEGMENT_STYLES[item.status],
              isCurrent && "border-solid border-white/90 ring-1 ring-white/70"
            )}
          >
            {glyphStatus ? (
              <StatusGlyph status={glyphStatus} size="sm" className="text-current" />
            ) : (
              <span
                aria-hidden="true"
                className={cn(
                  "h-1 w-2 rounded-full",
                  isCurrent ? "bg-white/90" : "bg-slate-500/70"
                )}
              />
            )}
            <span className="sr-only">
              Tur {index + 1}: {summary}
            </span>
          </li>
        )
      })}
    </ol>
  )
}
