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

/**
 * Pure transition helper for `useCompletionFocus`.
 * Only triggers focus when a game was previously active (`ready && !finished`)
 * and transitions to `finished`, preventing focus jumps on already-finished loads.
 */
export function nextCompletionFocusState(
  wasActive: boolean,
  ready: boolean,
  finished: boolean
): { wasActive: boolean; shouldFocus: boolean } {
  if (!ready) return { wasActive: false, shouldFocus: false }
  if (!finished) return { wasActive: true, shouldFocus: false }
  return { wasActive: false, shouldFocus: wasActive }
}

/**
 * Returns a ref for the result or share button and focuses it once when an
 * active game transitions from unfinished to finished.
 */
export function useCompletionFocus<T extends HTMLElement = HTMLButtonElement>(ready: boolean, finished: boolean) {
  const resultRef = useRef<T | null>(null)
  const wasActiveRef = useRef(false)
  const restoreFocus = useFocusReturn()

  useEffect(() => {
    const next = nextCompletionFocusState(wasActiveRef.current, ready, finished)
    wasActiveRef.current = next.wasActive
    if (next.shouldFocus) {
      restoreFocus(() => resultRef.current)
    }
  }, [ready, finished, restoreFocus])

  return resultRef
}
