"use client"

import {
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"

// Common two-letter searches can match over a thousand names. Render more as the user scrolls.
const OPTION_BATCH = 64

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
  showStatus?: boolean
  fitViewport?: boolean | "overlay"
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
  showStatus = false,
  fitViewport = false,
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
  const [renderLimit, setRenderLimit] = useState(OPTION_BATCH)
  const fieldRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const optionRefs = useRef<Array<HTMLLIElement | null>>([])

  const isOpen = !disabled && open && options.length > 0
  const getOptionId = (index: number) => `${listboxId}-option-${index}`

  // Reset the selection before showing new results. A late reset can undo a touch scroll.
  useLayoutEffect(() => {
    setActiveIndex(options.length ? 0 : -1)
    setRenderLimit(OPTION_BATCH)
    if (listRef.current) listRef.current.scrollTop = 0
  }, [options])

  // A timed picker stays put when results grow or the phone keyboard appears.
  // Position the menu inside the visible part of the screen without scrolling the page.
  useLayoutEffect(() => {
    const field = fieldRef.current
    const list = listRef.current
    if (fitViewport !== "overlay" || !isOpen || !field || !list) return
    const viewport = window.visualViewport
    const panel = field.closest("[data-picker-panel]") ?? field
    const toolbar = document.querySelector(".game-toolbar")
    const place = () => {
      const rect = field.getBoundingClientRect()
      const top = viewport?.offsetTop ?? 0
      const below = top + (viewport?.height ?? window.innerHeight) - rect.bottom - 12
      // A phone can pan just the visual viewport, leaving part of the toolbar offscreen.
      // Keep the timer and matchup visible whenever a result fits above the whole panel.
      const visibleTop = Math.max(top, toolbar?.getBoundingClientRect().bottom ?? top)
      const panelTop = panel.getBoundingClientRect().top
      const anchor = panelTop - visibleTop >= 56 ? panelTop : rect.top
      const above = anchor - visibleTop - 12
      const flip = below < 96 && above > below
      list.style.top = flip ? "auto" : "calc(100% + 4px)"
      list.style.bottom = flip ? `calc(100% + ${rect.top - anchor + 4}px)` : "auto"
      list.style.maxHeight = `${Math.max(44, Math.min(288, flip ? above : below))}px`
    }
    place()
    window.addEventListener("scroll", place, { passive: true })
    window.addEventListener("resize", place)
    viewport?.addEventListener("scroll", place)
    viewport?.addEventListener("resize", place)
    return () => {
      window.removeEventListener("scroll", place)
      window.removeEventListener("resize", place)
      viewport?.removeEventListener("scroll", place)
      viewport?.removeEventListener("resize", place)
      list.style.top = list.style.bottom = list.style.maxHeight = ""
    }
  }, [fitViewport, isOpen])

  useEffect(() => {
    const field = fieldRef.current
    const list = listRef.current
    if (fitViewport !== true || !open || !field || !list) return
    // The soft keyboard can shrink the visual viewport without resizing the page.
    // Keep room for the sticky header, field label and input above the results.
    const viewport = window.visualViewport
    const fit = () => {
      const height = viewport?.height ?? window.innerHeight
      list.style.maxHeight = `${Math.max(80, Math.min(288, height - 160))}px`
      field.scrollIntoView({ block: "nearest" })
    }
    fit()
    const target = viewport ?? window
    target.addEventListener("resize", fit)
    return () => {
      target.removeEventListener("resize", fit)
      list.style.maxHeight = ""
    }
  }, [fitViewport, open, options])

  useLayoutEffect(() => {
    const active = optionRefs.current[activeIndex]
    const list = listRef.current
    if (!isOpen || !active || !list) return
    if (fitViewport !== "overlay") {
      active.scrollIntoView({ block: "nearest" })
      return
    }
    // scrollIntoView would also move the document, even on the first result.
    const row = active.getBoundingClientRect()
    const box = list.getBoundingClientRect()
    if (row.top < box.top) list.scrollTop += row.top - box.top
    else if (row.bottom > box.bottom) list.scrollTop += row.bottom - box.bottom
  }, [isOpen, activeIndex, fitViewport])

  const activeOutsideList = () => {
    const list = listRef.current
    const active = optionRefs.current[activeIndex]
    if (!fitViewport || !list || !active) return false
    const row = active.getBoundingClientRect()
    const box = list.getBoundingClientRect()
    return row.bottom <= box.top || row.top >= box.bottom
  }

  const selectOption = (option: T) => {
    setOpen(false)
    setActiveIndex(-1)
    onSelect(option)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (options.length === 0) return
      event.preventDefault()
      const down = event.key === "ArrowDown"
      const current = open && activeIndex >= 0 ? activeIndex : down ? -1 : 0
      const next = (current + (down ? 1 : -1) + options.length) % options.length
      setOpen(true)
      setRenderLimit((limit) => Math.max(limit, next + 1))
      setActiveIndex(next)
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
      setRenderLimit(options.length)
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
        // Enter can arrive before the browser delivers the scroll event.
        if (activeOutsideList()) setActiveIndex(-1)
        else selectOption(options[activeIndex])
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
    <div
      ref={fieldRef}
      className={cn("w-full", fitViewport && "scroll-mt-16 scroll-mb-2", fitViewport === "overlay" && "relative", className)}
    >
      <div className={showStatus ? "flex flex-wrap justify-between gap-x-2 text-xs text-slate-300" : undefined}>
        <label
          htmlFor={inputId}
          className={cn("block text-xs font-medium text-slate-300 mb-1.5 text-left", labelClassName)}
        >
          {label}
        </label>
        <div role="status" aria-live="polite" aria-atomic="true" className={showStatus ? "tabular-nums" : "sr-only"}>
          {statusMessage}
        </div>
      </div>
      <div className={cn(action ? "flex gap-2" : undefined)}>
        <Input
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
            if (fitViewport || options.length > 0) {
              setActiveIndex(options.length ? 0 : -1)
              setOpen(true)
            }
            onFocus?.(event)
          }}
          onClick={() => {
            if (!open && options.length) {
              setActiveIndex(0)
              setOpen(true)
            }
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
            "px-4 py-3 disabled:opacity-60",
            action && "flex-1 min-w-0",
            inputClassName
          )}
        />
        {action}
      </div>
      <ul
        ref={listRef}
        id={listboxId}
        role="listbox"
        aria-label={listboxLabel ?? label}
        hidden={!isOpen}
        onScroll={(event) => {
          const list = event.currentTarget
          if (activeOutsideList()) setActiveIndex(-1)
          if (renderLimit < options.length && list.scrollHeight - list.scrollTop - list.clientHeight < 120) {
            setRenderLimit(renderLimit + OPTION_BATCH)
          }
        }}
        className={cn(
          isOpen
            ? "mt-1 w-full max-h-72 overflow-y-auto rounded-xl border border-white/10 bg-slate-900/95 shadow-2xl"
            : "hidden",
          isOpen && fitViewport === "overlay" && "absolute -inset-x-3 z-10 mt-0 w-auto overscroll-contain border-white/30 bg-slate-900",
          isOpen && listboxClassName
        )}
      >
        {isOpen &&
          options.slice(0, renderLimit).map((option, index) => {
            const active = index === activeIndex
            return (
              <li
                key={getOptionKey(option)}
                id={getOptionId(index)}
                ref={(el) => {
                  optionRefs.current[index] = el
                }}
                role="option"
                aria-posinset={index + 1}
                aria-setsize={options.length}
                aria-selected={active}
                onMouseDown={(event) => event.preventDefault()}
                onMouseMove={() => setActiveIndex(index)}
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
