"use client"

import {
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  useEffect,
  useId,
  useRef,
  useState,
} from "react"
import { cn } from "@/lib/utils"

export type ComboboxProps<T> = {
  label: string
  value: string
  onValueChange: (value: string) => void
  options: T[]
  getOptionKey: (option: T) => string | number
  renderOption: (option: T, state: { active: boolean; index: number }) => ReactNode
  onSelect: (option: T) => void
  onSubmitFreeText?: () => void
  placeholder?: string
  disabled?: boolean
  inputRef?: Ref<HTMLInputElement>
  onFocus?: (event: FocusEvent<HTMLInputElement>) => void
  onBlur?: (event: FocusEvent<HTMLInputElement>) => void
  action?: ReactNode
  listboxLabel?: string
  getStatusMessage?: (count: number, query: string, isOpen: boolean) => string
  className?: string
  labelClassName?: string
  inputClassName?: string
  listboxClassName?: string
  optionClassName?: (active: boolean) => string
}

function defaultStatusMessage(count: number, query: string, isOpen: boolean): string {
  if (!query.trim()) return ""
  if (count === 0) return "Sonuç bulunamadı."
  if (!isOpen) return ""
  return `${count} sonuç bulundu.`
}

export function Combobox<T>({
  label,
  value,
  onValueChange,
  options,
  getOptionKey,
  renderOption,
  onSelect,
  onSubmitFreeText,
  placeholder,
  disabled = false,
  inputRef,
  onFocus,
  onBlur,
  action,
  listboxLabel,
  getStatusMessage = defaultStatusMessage,
  className,
  labelClassName,
  inputClassName,
  listboxClassName,
  optionClassName,
}: ComboboxProps<T>) {
  const baseId = useId()
  const inputId = `${baseId}-input`
  const listboxId = `${baseId}-listbox`
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const optionRefs = useRef<Array<HTMLLIElement | null>>([])

  const isOpen = !disabled && open && options.length > 0
  const getOptionId = (index: number) => `${listboxId}-option-${index}`

  useEffect(() => {
    if (!open || options.length === 0) {
      setActiveIndex(-1)
      return
    }
    setActiveIndex(0)
  }, [options, open])

  useEffect(() => {
    if (isOpen && activeIndex >= 0) {
      optionRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" })
    }
  }, [isOpen, activeIndex])

  const selectOption = (option: T) => {
    setOpen(false)
    setActiveIndex(-1)
    onSelect(option)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      if (options.length === 0) return
      event.preventDefault()
      if (!open) {
        setOpen(true)
        setActiveIndex(0)
      } else {
        setActiveIndex((current) => (current < 0 ? 0 : (current + 1) % options.length))
      }
      return
    }

    if (event.key === "ArrowUp") {
      if (options.length === 0) return
      event.preventDefault()
      if (!open) {
        setOpen(true)
        setActiveIndex(options.length - 1)
      } else {
        setActiveIndex((current) => (current <= 0 ? options.length - 1 : current - 1))
      }
      return
    }

    if (event.key === "Home") {
      if (!isOpen) return
      event.preventDefault()
      setActiveIndex(0)
      return
    }

    if (event.key === "End") {
      if (!isOpen) return
      event.preventDefault()
      setActiveIndex(options.length - 1)
      return
    }

    if (event.key === "Escape") {
      if (open) {
        event.preventDefault()
        setOpen(false)
        setActiveIndex(-1)
      }
      return
    }

    if (event.key === "Enter") {
      if (isOpen && activeIndex >= 0 && options[activeIndex]) {
        event.preventDefault()
        selectOption(options[activeIndex])
        return
      }
      if (onSubmitFreeText) {
        event.preventDefault()
        onSubmitFreeText()
      }
    }
  }

  const activeOptionId =
    isOpen && activeIndex >= 0 && activeIndex < options.length ? getOptionId(activeIndex) : undefined
  const statusMessage = getStatusMessage(options.length, value, isOpen)

  return (
    <div className={cn("w-full", className)}>
      <label
        htmlFor={inputId}
        className={cn("block text-xs font-medium text-slate-300 mb-1.5 text-left", labelClassName)}
      >
        {label}
      </label>
      <div className={cn(action ? "flex gap-2" : undefined)}>
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={isOpen}
          aria-controls={listboxId}
          aria-activedescendant={activeOptionId}
          value={value}
          disabled={disabled}
          onChange={(event) => {
            onValueChange(event.target.value)
            setOpen(true)
          }}
          onKeyDown={handleKeyDown}
          onFocus={(event) => {
            if (options.length > 0) setOpen(true)
            onFocus?.(event)
          }}
          onBlur={(event) => {
            setOpen(false)
            setActiveIndex(-1)
            onBlur?.(event)
          }}
          placeholder={placeholder}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          className={cn(
            "w-full bg-slate-800/70 border border-white/15 rounded-xl px-4 py-3 text-base text-white placeholder-slate-500 focus:outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-400/50 disabled:opacity-60 transition-all",
            action && "flex-1 min-w-0",
            inputClassName
          )}
        />
        {action}
      </div>
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
        {statusMessage}
      </div>
      <ul
        id={listboxId}
        role="listbox"
        aria-label={listboxLabel ?? label}
        hidden={!isOpen}
        className={cn(
          isOpen
            ? "mt-1 w-full max-h-72 overflow-y-auto rounded-xl border border-white/10 bg-slate-900/95 shadow-2xl"
            : "hidden",
          listboxClassName
        )}
      >
        {isOpen &&
          options.map((option, index) => {
            const active = index === activeIndex
            return (
              <li
                key={getOptionKey(option)}
                id={getOptionId(index)}
                ref={(el) => {
                  optionRefs.current[index] = el
                }}
                role="option"
                aria-selected={active}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => selectOption(option)}
                className={cn(
                  "cursor-pointer select-none w-full text-left transition-colors",
                  optionClassName
                    ? optionClassName(active)
                    : cn("px-4 py-2.5 flex flex-col", active ? "bg-emerald-600/30 text-white" : "hover:bg-white/5")
                )}
              >
                {renderOption(option, { active, index })}
              </li>
            )
          })}
      </ul>
    </div>
  )
}
