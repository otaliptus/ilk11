import fs from "node:fs"
import path from "node:path"
import { describe, expect, it, vi } from "vitest"

vi.mock("next/font/local", () => ({
  default: () => ({ variable: "" }),
}))

vi.mock("@/app/globals.css", () => ({}))

describe("root viewport configuration", () => {
  it("allows mobile pinch zoom by omitting maximumScale and userScalable", async () => {
    const { viewport } = await import("@/app/layout")

    expect(viewport.width).toBe("device-width")
    expect(viewport.initialScale).toBe(1)
    expect(viewport.maximumScale).toBeUndefined()
    expect(viewport.userScalable).toBeUndefined()
  })

  it("preserves double-tap zoom protection in globals.css", () => {
    const css = fs.readFileSync(path.join(__dirname, "..", "app", "globals.css"), "utf8")

    expect(css).toContain("-webkit-text-size-adjust: 100%;")
    expect(css).toContain("touch-action: manipulation;")
  })
})
