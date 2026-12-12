import { describe, expect, it } from "vitest"
import { findNextUnsolvedIndex, isFocusableElement } from "@/lib/games/use-focus-return"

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

  it("returns null when all cells are solved or array is empty", () => {
    expect(findNextUnsolvedIndex([true, true, true], 0)).toBe(null)
    expect(findNextUnsolvedIndex([], 0)).toBe(null)
  })
})
