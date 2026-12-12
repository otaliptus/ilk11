import { cn } from "@/lib/utils"

type Props = {
  score: number
  max: number
  className?: string
}

export function GameScore({ score, max, className }: Props) {
  return (
    <output
      aria-atomic="true"
      className={cn("inline-flex shrink-0 items-baseline gap-1.5 whitespace-nowrap text-sm text-slate-200", className)}
    >
      Skor <span className="font-bold tabular-nums text-emerald-300">{score}/{max}</span>
    </output>
  )
}
