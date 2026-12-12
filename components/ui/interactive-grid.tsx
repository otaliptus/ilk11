"use client"

import * as React from "react"

import { cn } from "@/lib/utils"

const InteractiveGrid = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div ref={ref} role="grid" className={cn(className)} {...props} />
))
InteractiveGrid.displayName = "InteractiveGrid"

const InteractiveGridRow = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div ref={ref} role="row" className={cn(className)} {...props} />
))
InteractiveGridRow.displayName = "InteractiveGridRow"

const InteractiveGridCell = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div ref={ref} role="gridcell" className={cn(className)} {...props} />
))
InteractiveGridCell.displayName = "InteractiveGridCell"

export type UseRovingGridOptions = {
  rows: number
  cols: number
  activeIndex: number | null
  isCellFocusable?: (index: number) => boolean
  onActiveChange?: (index: number) => void
}

export function useRovingGrid<T extends HTMLElement = HTMLElement>({
  rows,
  cols,
  activeIndex,
  isCellFocusable,
  onActiveChange,
}: UseRovingGridOptions) {
  const containerRef = React.useRef<T | null>(null)
  const total = rows * cols

  const canFocus = React.useCallback(
    (index: number) => {
      if (index < 0 || index >= total) return false
      return isCellFocusable ? isCellFocusable(index) : true
    },
    [total, isCellFocusable]
  )

  const resolvedActiveIndex = React.useMemo(() => {
    if (activeIndex !== null && canFocus(activeIndex)) return activeIndex
    for (let i = 0; i < total; i += 1) {
      if (canFocus(i)) return i
    }
    return null
  }, [activeIndex, canFocus, total])

  const focusCell = React.useCallback((index: number) => {
    const el = containerRef.current?.querySelector<HTMLElement>(
      `[data-cell="${index}"]`
    )
    if (el && !("disabled" in el && (el as HTMLButtonElement).disabled)) {
      el.focus()
    }
  }, [])

  const getTabIndex = React.useCallback(
    (index: number): 0 | -1 => (index === resolvedActiveIndex ? 0 : -1),
    [resolvedActiveIndex]
  )

  const findNext = React.useCallback(
    (from: number, dRow: number, dCol: number): number | null => {
      let row = Math.floor(from / cols)
      let col = from % cols
      for (;;) {
        row += dRow
        col += dCol
        if (row < 0 || col < 0 || row >= rows || col >= cols) return null
        const candidate = row * cols + col
        if (canFocus(candidate)) return candidate
      }
    },
    [rows, cols, canFocus]
  )

  const onKeyDown = React.useCallback(
    (event: React.KeyboardEvent<HTMLElement>) => {
      const target = (event.target as HTMLElement | null)?.closest<HTMLElement>(
        "[data-cell]"
      )
      const current = target
        ? Number(target.getAttribute("data-cell"))
        : resolvedActiveIndex
      if (current === null || Number.isNaN(current)) return

      let next: number | null = null
      switch (event.key) {
        case "ArrowRight":
          next = findNext(current, 0, 1)
          break
        case "ArrowLeft":
          next = findNext(current, 0, -1)
          break
        case "ArrowDown":
          next = findNext(current, 1, 0)
          break
        case "ArrowUp":
          next = findNext(current, -1, 0)
          break
        case "Home": {
          const rowStart = Math.floor(current / cols) * cols
          for (let c = 0; c < cols; c += 1) {
            if (canFocus(rowStart + c)) {
              next = rowStart + c
              break
            }
          }
          break
        }
        case "End": {
          const rowStart = Math.floor(current / cols) * cols
          for (let c = cols - 1; c >= 0; c -= 1) {
            if (canFocus(rowStart + c)) {
              next = rowStart + c
              break
            }
          }
          break
        }
        default:
          return
      }

      event.preventDefault()
      if (next !== null && next !== current) {
        onActiveChange?.(next)
        focusCell(next)
      }
    },
    [resolvedActiveIndex, findNext, cols, canFocus, onActiveChange, focusCell]
  )

  return {
    containerRef,
    resolvedActiveIndex,
    focusCell,
    getTabIndex,
    onKeyDown,
  }
}

export { InteractiveGrid, InteractiveGridRow, InteractiveGridCell }
