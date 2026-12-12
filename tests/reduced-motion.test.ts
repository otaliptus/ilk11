import { afterEach, describe, expect, it, vi } from "vitest"
import { prefersReducedMotion, scrollIntoViewRespectingMotion } from "@/lib/utils"

function mockMatchMedia(matches: boolean) {
  const matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: query === "(prefers-reduced-motion: reduce)" ? matches : false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }))
  vi.stubGlobal("window", { matchMedia })
  return matchMedia
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("prefersReducedMotion", () => {
  it("returns false when window is undefined (SSR / Node)", () => {
    vi.stubGlobal("window", undefined)
    expect(prefersReducedMotion()).toBe(false)
  })

  it("returns false when matchMedia is unavailable", () => {
    vi.stubGlobal("window", {})
    expect(prefersReducedMotion()).toBe(false)
  })

  it("returns true when prefers-reduced-motion: reduce matches", () => {
    const matchMedia = mockMatchMedia(true)
    expect(prefersReducedMotion()).toBe(true)
    expect(matchMedia).toHaveBeenCalledWith("(prefers-reduced-motion: reduce)")
  })

  it("returns false when prefers-reduced-motion: reduce does not match", () => {
    const matchMedia = mockMatchMedia(false)
    expect(prefersReducedMotion()).toBe(false)
    expect(matchMedia).toHaveBeenCalledWith("(prefers-reduced-motion: reduce)")
  })
})

describe("scrollIntoViewRespectingMotion", () => {
  it("calls scrollIntoView with behavior 'auto' when reduced motion is active", () => {
    mockMatchMedia(true)
    const scrollIntoView = vi.fn()
    scrollIntoViewRespectingMotion({ scrollIntoView }, { block: "start" })
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "start", behavior: "auto" })
  })

  it("replaces explicit behavior 'smooth' with 'auto' when reduced motion is active", () => {
    mockMatchMedia(true)
    const scrollIntoView = vi.fn()
    scrollIntoViewRespectingMotion({ scrollIntoView }, { behavior: "smooth", block: "center" })
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "center", behavior: "auto" })
  })

  it("calls scrollIntoView with behavior 'smooth' when reduced motion is not active", () => {
    mockMatchMedia(false)
    const scrollIntoView = vi.fn()
    scrollIntoViewRespectingMotion({ scrollIntoView }, { block: "center" })
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "center", behavior: "smooth" })
  })

  it("defaults to behavior 'smooth' without throwing when window is unavailable", () => {
    vi.stubGlobal("window", undefined)
    const scrollIntoView = vi.fn()
    scrollIntoViewRespectingMotion({ scrollIntoView }, { block: "start" })
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "start", behavior: "smooth" })
  })

  it("preserves non-smooth behaviors such as 'instant'", () => {
    mockMatchMedia(false)
    const scrollIntoView = vi.fn()
    scrollIntoViewRespectingMotion({ scrollIntoView }, { behavior: "instant", block: "nearest" })
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest", behavior: "instant" })
  })

  it("safely no-ops when element is null or undefined", () => {
    mockMatchMedia(true)
    expect(() => scrollIntoViewRespectingMotion(null, { block: "start" })).not.toThrow()
    expect(() => scrollIntoViewRespectingMotion(undefined, { block: "center" })).not.toThrow()
  })
})
