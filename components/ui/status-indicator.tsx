import { AlertTriangle, Check, Circle, X, type LucideIcon } from "lucide-react"
import { cn } from "@/lib/utils"

export type StatusKind =
  | "correct"
  | "present"
  | "near"
  | "absent"
  | "wrong"
  | "selected"
  | "active"
  | "win"
  | "loss"
  | "overflow"
  | "urgent"

export interface StatusMeta {
  label: string
  icon: LucideIcon
  fillIcon?: boolean
  borderClass: string
  pillClass: string
  surfaceClass: string
  glyphClass: string
}

export const STATUS_META: Record<StatusKind, StatusMeta> = {
  correct: {
    label: "Doğru",
    icon: Check,
    borderClass: "border-solid border-emerald-300",
    pillClass: "bg-emerald-950/60 border-solid border-emerald-300/80 text-emerald-100",
    surfaceClass: "bg-emerald-700 border-solid border-emerald-300 text-white",
    glyphClass: "text-white",
  },
  present: {
    label: "Yanlış yerde",
    icon: Circle,
    fillIcon: true,
    borderClass: "border-dashed border-amber-200",
    pillClass: "bg-amber-950/60 border-dashed border-amber-200/80 text-amber-100",
    surfaceClass: "bg-amber-700 border-dashed border-amber-200 text-white",
    glyphClass: "text-white",
  },
  near: {
    label: "Yakın",
    icon: Circle,
    fillIcon: true,
    borderClass: "border-dashed border-amber-200",
    pillClass: "bg-amber-950/60 border-dashed border-amber-200/80 text-amber-100",
    surfaceClass: "bg-amber-700 border-dashed border-amber-200 text-white",
    glyphClass: "text-white",
  },
  absent: {
    label: "Yok",
    icon: X,
    borderClass: "border-solid border-slate-400/70",
    pillClass: "bg-slate-800/80 border-solid border-slate-400/70 text-slate-200",
    surfaceClass: "bg-slate-600 border-solid border-slate-400/70 text-slate-200",
    glyphClass: "text-slate-200",
  },
  wrong: {
    label: "Yanlış",
    icon: X,
    borderClass: "border-dashed border-red-300/80",
    pillClass: "bg-red-950/70 border-dashed border-red-300/80 text-red-100",
    surfaceClass: "bg-red-700 border-dashed border-red-300/80 text-white",
    glyphClass: "text-red-100",
  },
  selected: {
    label: "Seçili",
    icon: Check,
    borderClass: "border-solid border-lime-200",
    pillClass: "bg-lime-950/70 border-solid border-lime-200/80 text-lime-100",
    surfaceClass: "bg-lime-300 border-solid border-lime-200 text-slate-950",
    glyphClass: "text-slate-950",
  },
  active: {
    label: "Aktif",
    icon: Circle,
    fillIcon: true,
    borderClass: "border-solid border-white/80",
    pillClass: "bg-white/15 border-solid border-white/70 text-white",
    surfaceClass: "bg-slate-700 border-solid border-white/80 text-white",
    glyphClass: "text-white",
  },
  win: {
    label: "Bildin",
    icon: Check,
    borderClass: "border-solid border-emerald-300",
    pillClass: "bg-emerald-950/70 border-solid border-emerald-300/80 text-emerald-100",
    surfaceClass: "bg-emerald-700 border-solid border-emerald-300 text-white",
    glyphClass: "text-emerald-100",
  },
  loss: {
    label: "Bilemedin",
    icon: X,
    borderClass: "border-dashed border-red-300/80",
    pillClass: "bg-red-950/70 border-dashed border-red-300/80 text-red-100",
    surfaceClass: "bg-red-700 border-dashed border-red-300/80 text-white",
    glyphClass: "text-red-100",
  },
  overflow: {
    label: "Hedef aşıldı",
    icon: AlertTriangle,
    borderClass: "border-dashed border-amber-300/80",
    pillClass: "bg-amber-950/70 border-dashed border-amber-300/80 text-amber-100",
    surfaceClass: "bg-amber-700 border-dashed border-amber-300/80 text-white",
    glyphClass: "text-amber-200",
  },
  urgent: {
    label: "Son saniyeler",
    icon: AlertTriangle,
    borderClass: "border-dashed border-red-300/80",
    pillClass: "bg-red-950/70 border-dashed border-red-300/80 text-red-100",
    surfaceClass: "bg-red-700 border-dashed border-red-300/80 text-white",
    glyphClass: "text-red-200",
  },
}

export function getStatusMeta(status: StatusKind): StatusMeta {
  return STATUS_META[status]
}

export function getStatusLabel(status: StatusKind, customLabel?: string): string {
  return customLabel ?? STATUS_META[status].label
}

export type StatusGlyphSize = "xxs" | "xs" | "sm" | "md"

const GLYPH_SIZE_CLASS: Record<StatusGlyphSize, { stroke: string; dot: string }> = {
  xxs: { stroke: "w-2 h-2", dot: "w-1.5 h-1.5" },
  xs: { stroke: "w-2.5 h-2.5", dot: "w-1.5 h-1.5" },
  sm: { stroke: "w-3 h-3", dot: "w-2 h-2" },
  md: { stroke: "w-3.5 h-3.5", dot: "w-2.5 h-2.5" },
}

export function StatusGlyph({
  status,
  size = "xs",
  className,
}: {
  status: StatusKind
  size?: StatusGlyphSize
  className?: string
}) {
  const meta = STATUS_META[status]
  const Icon = meta.icon
  const sizeClass = meta.fillIcon ? GLYPH_SIZE_CLASS[size].dot : GLYPH_SIZE_CLASS[size].stroke

  return (
    <Icon
      aria-hidden="true"
      strokeWidth={meta.fillIcon ? 2 : 3}
      fill={meta.fillIcon ? "currentColor" : "none"}
      className={cn("shrink-0", sizeClass, meta.glyphClass, className)}
    />
  )
}

export interface StatusIndicatorProps {
  status: StatusKind
  label?: string
  variant?: "corner" | "pill" | "inline" | "swatch"
  size?: StatusGlyphSize
  srOnly?: boolean
  hideGlyph?: boolean
  className?: string
  glyphClassName?: string
}

export function StatusIndicator({
  status,
  label,
  variant = "pill",
  size = "sm",
  srOnly = true,
  hideGlyph = false,
  className,
  glyphClassName,
}: StatusIndicatorProps) {
  const meta = STATUS_META[status]
  const text = label ?? meta.label

  if (variant === "corner") {
    return (
      <>
        {!hideGlyph && (
          <StatusGlyph
            status={status}
            size={size}
            className={cn("pointer-events-none absolute top-0.5 right-0.5", glyphClassName, className)}
          />
        )}
        {srOnly && <span className="sr-only">, {text}</span>}
      </>
    )
  }

  if (variant === "inline") {
    return (
      <span className={cn("inline-flex items-center gap-1 font-bold", className)}>
        {!hideGlyph && <StatusGlyph status={status} size={size} className={glyphClassName} />}
        <span>{text}</span>
      </span>
    )
  }

  if (variant === "swatch") {
    return (
      <span className={cn("inline-flex items-center gap-1.5", className)}>
        {!hideGlyph && (
          <span
            aria-hidden="true"
            className={cn(
              "flex h-4 w-4 shrink-0 items-center justify-center rounded border",
              meta.surfaceClass
            )}
          >
            <StatusGlyph status={status} size={size} className={glyphClassName} />
          </span>
        )}
        <span>{text}</span>
      </span>
    )
  }

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-bold leading-none",
        meta.pillClass,
        className
      )}
    >
      {!hideGlyph && <StatusGlyph status={status} size={size} className={cn("text-current", glyphClassName)} />}
      <span>{text}</span>
    </span>
  )
}
