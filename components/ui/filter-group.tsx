import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from "react"
import { Check } from "lucide-react"
import { cn } from "@/lib/utils"

export interface FilterGroupProps extends HTMLAttributes<HTMLDivElement> {
  label: string
  children: ReactNode
}

export function FilterGroup({ label, className, children, ...props }: FilterGroupProps) {
  return (
    <div role="group" aria-label={label} className={cn("w-full", className)} {...props}>
      {children}
    </div>
  )
}

export interface FilterButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type"> {
  selected: boolean
  activeClassName?: string
  inactiveClassName?: string
  showCheck?: boolean
  children: ReactNode
}

export function FilterButton({
  selected,
  activeClassName,
  inactiveClassName,
  showCheck = true,
  className,
  children,
  ...props
}: FilterButtonProps) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      className={cn(
        "relative flex items-center justify-center gap-1 rounded-lg border text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white",
        selected
          ? cn("ring-1 ring-white/85 border-white/80 text-white", activeClassName)
          : cn("border-transparent", inactiveClassName),
        className
      )}
      {...props}
    >
      {selected && showCheck && <Check aria-hidden="true" className="h-3 w-3 shrink-0" strokeWidth={3} />}
      {children}
      {selected && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-1.5 bottom-0.5 h-0.5 rounded-full bg-white"
        />
      )}
    </button>
  )
}
