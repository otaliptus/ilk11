import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { cn } from "@/lib/utils"

const DIALOG_SOURCE = fs.readFileSync(
  path.join(__dirname, "..", "components", "ui", "dialog.tsx"),
  "utf8"
)
const GLOBALS_CSS = fs.readFileSync(
  path.join(__dirname, "..", "app", "globals.css"),
  "utf8"
)

const BASE_DIALOG_CLASSES =
  "fixed left-[50%] top-[50%] z-50 grid w-[calc(100vw-1.5rem)] max-w-lg dialog-viewport-fallback max-h-[85dvh] translate-x-[-50%] translate-y-[-50%] gap-4 overflow-y-auto overscroll-contain border bg-background p-6 shadow-lg duration-200 motion-reduce:duration-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 motion-reduce:data-[state=open]:animate-none motion-reduce:data-[state=closed]:animate-none sm:rounded-lg"

describe("DialogContent viewport bounds and scrollability", () => {
  it("defines 85vh fallback in @layer components so max-h utilities always override it", () => {
    expect(GLOBALS_CSS).toMatch(
      /@layer components\s*\{[\s\S]*?\.dialog-viewport-fallback\s*\{[\s\S]*?max-height:\s*85vh;/
    )
  })

  it("constrains DialogContent to viewport width and dynamic height with vertical scrolling", () => {
    expect(DIALOG_SOURCE).toContain("w-[calc(100vw-1.5rem)]")
    expect(DIALOG_SOURCE).toContain("dialog-viewport-fallback")
    expect(DIALOG_SOURCE).toContain("max-h-[85dvh]")
    expect(DIALOG_SOURCE).toContain("overflow-y-auto")
    expect(DIALOG_SOURCE).toContain("overscroll-contain")
  })

  it("defaults DialogContent tabIndex to 0 for keyboard scrolling while allowing consumer override", () => {
    expect(DIALOG_SOURCE).toContain("tabIndex={tabIndex ?? 0}")
  })

  it("sizes DialogPrimitive.Close to at least 24x24 CSS px (h-7 w-7 = 28x28)", () => {
    expect(DIALOG_SOURCE).toContain("inline-flex h-7 w-7 items-center justify-center")
  })

  it("preserves reduced-motion guards on DialogOverlay and DialogContent", () => {
    expect(DIALOG_SOURCE).toContain("motion-reduce:duration-0")
    expect(DIALOG_SOURCE).toContain("motion-reduce:data-[state=open]:animate-none")
    expect(DIALOG_SOURCE).toContain("motion-reduce:data-[state=closed]:animate-none")
  })

  it("preserves tailwind-merge override compatibility for WordleDialog", () => {
    const merged = cn(
      BASE_DIALOG_CLASSES,
      "font-mono glass text-white overflow-hidden focus:outline-none fixed left-0 right-0 bottom-0 top-auto translate-x-0 translate-y-0 w-full max-w-none rounded-t-2xl rounded-b-none p-2 max-h-[94dvh] sm:left-[50%] sm:right-auto sm:bottom-auto sm:top-[50%] sm:translate-x-[-50%] sm:translate-y-[-50%] sm:w-[90vw] sm:max-w-lg sm:rounded-2xl sm:p-4 sm:max-h-[92dvh]"
    )

    expect(merged).toContain("overflow-hidden")
    expect(merged).not.toContain("overflow-y-auto")
    expect(merged).toContain("max-h-[94dvh]")
    expect(merged).not.toContain("max-h-[85dvh]")
    expect(merged).toContain("w-full")
    expect(merged).not.toContain("w-[calc(100vw-1.5rem)]")
    expect(merged).toContain("max-w-none")
  })

  it("preserves tailwind-merge override compatibility for leaderboard modals", () => {
    const merged = cn(
      BASE_DIALOG_CLASSES,
      "font-mono sm:max-w-md glass rounded-2xl flex flex-col items-center min-h-[60vh] max-h-[85vh]"
    )

    expect(merged).toContain("flex")
    expect(merged).not.toMatch(/\bgrid\b/)
    expect(merged).toContain("max-h-[85vh]")
    expect(merged).not.toContain("max-h-[85dvh]")
  })

  it("preserves tailwind-merge override compatibility for Formation share/completion modals", () => {
    const merged = cn(
      BASE_DIALOG_CLASSES,
      "font-mono sm:max-w-md flex flex-col items-center glass rounded-2xl max-h-[90vh] overflow-y-auto"
    )

    expect(merged).toContain("max-h-[90vh]")
    expect(merged).not.toContain("max-h-[85dvh]")
    expect(merged).toContain("overflow-y-auto")
  })
})
