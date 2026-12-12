import { describe, expect, it } from "vitest"
import {
  findNextUnsolvedIndex,
  isFocusableElement,
  nextCompletionFocusState,
} from "@/lib/games/use-focus-return"

describe("isFocusableElement", () => {
  it("returns false for null or undefined", () => {
    expect(isFocusableElement(null)).toBe(false)
    expect(isFocusableElement(undefined)).toBe(false)
  })

  it("returns false when element is disconnected", () => {
    const el = {
      isConnected: false,
      disabled: false,
      getAttribute: () => null,
    } as unknown as HTMLElement
    expect(isFocusableElement(el)).toBe(false)
  })

  it("returns false when element is disabled or aria-disabled", () => {
    const disabledBtn = {
      isConnected: true,
      disabled: true,
      getAttribute: () => null,
    } as unknown as HTMLElement
    const ariaDisabled = {
      isConnected: true,
      disabled: false,
      getAttribute: (name: string) => (name === "aria-disabled" ? "true" : null),
    } as unknown as HTMLElement
    expect(isFocusableElement(disabledBtn)).toBe(false)
    expect(isFocusableElement(ariaDisabled)).toBe(false)
  })

  it("returns true when element is connected and enabled", () => {
    const enabledBtn = {
      isConnected: true,
      disabled: false,
      getAttribute: () => null,
    } as unknown as HTMLElement
    expect(isFocusableElement(enabledBtn)).toBe(true)
  })
})

describe("findNextUnsolvedIndex", () => {
  it("finds the next unsolved cell after currentIndex", () => {
    expect(findNextUnsolvedIndex([true, null, null], 0)).toBe(1)
    expect(findNextUnsolvedIndex([true, true, null], 0)).toBe(2)
  })

  it("wraps around to earlier unsolved cells", () => {
    expect(findNextUnsolvedIndex([null, true, true], 2)).toBe(0)
    expect(findNextUnsolvedIndex([true, null, true], 2)).toBe(1)
  })

  it("finds the first unsolved cell when starting from -1", () => {
    expect(findNextUnsolvedIndex([null, true, null], -1)).toBe(0)
    expect(findNextUnsolvedIndex([true, null, null], -1)).toBe(1)
    expect(findNextUnsolvedIndex([true, true, true], -1)).toBe(null)
  })

  it("returns null when all cells are solved or array is empty", () => {
    expect(findNextUnsolvedIndex([true, true, true], 0)).toBe(null)
    expect(findNextUnsolvedIndex([], 0)).toBe(null)
  })
})

describe("nextCompletionFocusState (useCompletionFocus transition guard)", () => {
  const runSequence = (steps: Array<{ ready: boolean; finished: boolean }>) => {
    let wasActive = false
    return steps.map(({ ready, finished }) => {
      const next = nextCompletionFocusState(wasActive, ready, finished)
      wasActive = next.wasActive
      return next
    })
  }

  it("triggers focus once when an active game transitions from unfinished to finished", () => {
    const results = runSequence([
      { ready: false, finished: false },
      { ready: true, finished: false },
      { ready: true, finished: false },
      { ready: true, finished: true },
      { ready: true, finished: true },
    ])

    expect(results).toEqual([
      { wasActive: false, shouldFocus: false },
      { wasActive: true, shouldFocus: false },
      { wasActive: true, shouldFocus: false },
      { wasActive: false, shouldFocus: true },
      { wasActive: false, shouldFocus: false },
    ])
  })

  it("does not trigger focus on initial load when revisiting an already-finished puzzle", () => {
    const results = runSequence([
      { ready: false, finished: false },
      { ready: true, finished: true },
      { ready: true, finished: true },
    ])

    expect(results.map((r) => r.shouldFocus)).toEqual([false, false, false])
  })

  it("does not trigger focus if finished is true before ready becomes true", () => {
    const results = runSequence([
      { ready: false, finished: true },
      { ready: true, finished: true },
    ])

    expect(results.map((r) => r.shouldFocus)).toEqual([false, false])
  })

  it("resets active tracking if ready drops back to false before loading a finished state", () => {
    const results = runSequence([
      { ready: true, finished: false },
      { ready: false, finished: false },
      { ready: true, finished: true },
    ])

    expect(results).toEqual([
      { wasActive: true, shouldFocus: false },
      { wasActive: false, shouldFocus: false },
      { wasActive: false, shouldFocus: false },
    ])
  })

  it("supports gated readiness such as AlfabeGame (ready && started)", () => {
    // Unstarted -> started -> finished (e.g. timer expiry without selection)
    const activeRun = runSequence([
      { ready: false, finished: false },
      { ready: false, finished: false },
      { ready: true, finished: false },
      { ready: true, finished: true },
    ])
    expect(activeRun.map((r) => r.shouldFocus)).toEqual([false, false, false, true])

    // Reloading an already-finished AlfabeGame
    const revisitRun = runSequence([
      { ready: false, finished: false },
      { ready: true, finished: true },
    ])
    expect(revisitRun.map((r) => r.shouldFocus)).toEqual([false, false])
  })
})
