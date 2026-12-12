import fs from "node:fs"
import path from "node:path"
import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { STATUS_META, StatusIndicator } from "@/components/ui/status-indicator"

;(globalThis as typeof globalThis & { React: typeof React }).React = React

const REPO_ROOT = path.resolve(__dirname, "..")

function collectTsxFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true })
  const files: string[] = []
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...collectTsxFiles(fullPath))
    } else if (entry.isFile() && entry.name.endsWith(".tsx")) {
      files.push(fullPath)
    }
  }
  return files
}

describe("STATUS_META swatch tokens", () => {
  it("uses accessible dark emerald, dark amber, and slate swatch surfaces", () => {
    expect(STATUS_META.correct.surfaceClass).toContain("bg-emerald-700")
    expect(STATUS_META.correct.surfaceClass).toContain("border-solid")
    expect(STATUS_META.correct.surfaceClass).toContain("text-white")

    expect(STATUS_META.present.surfaceClass).toContain("bg-amber-700")
    expect(STATUS_META.present.surfaceClass).toContain("border-dashed")
    expect(STATUS_META.present.surfaceClass).toContain("text-white")

    expect(STATUS_META.near.surfaceClass).toContain("bg-amber-700")
    expect(STATUS_META.near.surfaceClass).toContain("border-dashed")
    expect(STATUS_META.near.surfaceClass).toContain("text-white")

    expect(STATUS_META.absent.surfaceClass).toContain("bg-slate-600")
    expect(STATUS_META.absent.surfaceClass).toContain("border-solid")
    expect(STATUS_META.absent.surfaceClass).toContain("text-slate-200")

    for (const meta of Object.values(STATUS_META)) {
      expect(meta.surfaceClass).not.toContain("bg-emerald-500")
      expect(meta.surfaceClass).not.toContain("bg-amber-500")
    }
  })

  it("renders StatusIndicator swatch variant with accessible surface, border cue, glyph, and label", () => {
    const correctHtml = renderToStaticMarkup(
      React.createElement(StatusIndicator, { status: "correct", variant: "swatch", size: "xs" })
    )
    expect(correctHtml).toContain("bg-emerald-700")
    expect(correctHtml).toContain("border-solid")
    expect(correctHtml).toContain('aria-hidden="true"')
    expect(correctHtml).toContain("<svg")
    expect(correctHtml).toContain("Doğru")

    const presentHtml = renderToStaticMarkup(
      React.createElement(StatusIndicator, { status: "present", variant: "swatch", size: "xs" })
    )
    expect(presentHtml).toContain("bg-amber-700")
    expect(presentHtml).toContain("border-dashed")
    expect(presentHtml).toContain("Yanlış yerde")

    const absentHtml = renderToStaticMarkup(
      React.createElement(StatusIndicator, { status: "absent", variant: "swatch", size: "xs" })
    )
    expect(absentHtml).toContain("bg-slate-600")
    expect(absentHtml).toContain("border-solid")
    expect(absentHtml).toContain("Yok")
  })
})

describe("Dark-surface contrast token regressions", () => {
  it("flags any regression of text-slate-500 in component files", () => {
    const componentFiles = collectTsxFiles(path.join(REPO_ROOT, "components"))
    const offenders: string[] = []

    for (const file of componentFiles) {
      const content = fs.readFileSync(file, "utf8")
      if (/\btext-slate-500\b/.test(content)) {
        offenders.push(path.relative(REPO_ROOT, file))
      }
    }

    expect(offenders).toEqual([])
  })

  it("renders WordleDialog legend via StatusIndicator swatch variant without low-contrast backgrounds", () => {
    const source = fs.readFileSync(path.join(REPO_ROOT, "components/wordle-dialog.tsx"), "utf8")
    expect(source).toContain('variant="swatch"')
    expect(source).not.toContain("bg-emerald-500")
    expect(source).not.toContain("bg-amber-500")
  })

  it("preserves AA contrast tokens in TeamSelectionModal and KimGame", () => {
    const teamModalSource = fs.readFileSync(
      path.join(REPO_ROOT, "components/team-selection-modal.tsx"),
      "utf8"
    )
    expect(teamModalSource).toContain("bg-emerald-700/80")
    expect(teamModalSource).toContain("hover:bg-emerald-600/70")
    expect(teamModalSource).toContain("text-emerald-100")
    expect(teamModalSource).toContain("text-red-100")
    expect(teamModalSource).not.toContain("text-emerald-200/70")
    expect(teamModalSource).not.toContain("text-red-200/70")

    const kimGameSource = fs.readFileSync(
      path.join(REPO_ROOT, "components/games/kim-game.tsx"),
      "utf8"
    )
    expect(kimGameSource).toContain("bg-emerald-700/80")
    expect(kimGameSource).toContain("bg-amber-700/80")
    expect(kimGameSource).not.toContain("bg-emerald-600/70")
    expect(kimGameSource).not.toContain("bg-amber-500/60")
    expect(kimGameSource).not.toContain("text-white/70")
  })
})
