"use client"

import { useCallback, useEffect, useRef } from "react"

/**
 * Returns true when an element is mounted in the DOM and can receive focus.
 */
export function isFocusableElement(el: HTMLElement | null | undefined): el is HTMLElement {
  if (!el || !el.isConnected) return false
  if ("disabled" in el && Boolean((el as HTMLButtonElement | HTMLInputElement).disabled)) return false
  if (el.getAttribute("aria-disabled") === "true") return false
  return true
}

/**
 * Finds the next unsolved index after `currentIndex` (wrapping around), or null if all are filled.
 */
export function findNextUnsolvedIndex(cells: readonly unknown[], currentIndex: number): number | null {
  const total = cells.length
  if (total === 0) return null
  for (let offset = 1; offset <= total; offset++) {
    const idx = (currentIndex + offset) % total
    if (!cells[idx]) return idx
  }
  return null
}

/**
 * Schedules focus restoration after React commits state changes using requestAnimationFrame,
 * verifying the resolved target is connected and enabled before focusing it.
 */
export function useFocusReturn() {
  const frameRef = useRef<number | null>(null)

  const cancel = useCallback(() => {
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current)
      frameRef.current = null
    }
  }, [])

  useEffect(() => cancel, [cancel])

  return useCallback(
    (getTarget: () => HTMLElement | null | undefined) => {
      cancel()
      frameRef.current = requestAnimationFrame(() => {
        frameRef.current = null
        const target = getTarget()
        if (isFocusableElement(target)) {
          target.focus()
        }
      })
    },
    [cancel]
  )
}
