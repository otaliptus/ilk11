import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { StatusIndicator, getStatusLabel } from "@/components/ui/status-indicator"
import { RoundProgressBar } from "@/components/ui/round-progress-bar"
import { FilterButton, FilterGroup } from "@/components/ui/filter-group"
import { WordleGrid } from "@/components/wordle-grid"
import { WordleKeyboard } from "@/components/wordle-keyboard"
import { Jersey } from "@/components/jersey"

;(globalThis as typeof globalThis & { React: typeof React }).React = React

describe("StatusIndicator", () => {
  it("maps semantic states to Turkish accessible labels", () => {
    expect(getStatusLabel("correct")).toBe("Doğru")
    expect(getStatusLabel("present")).toBe("Yanlış yerde")
    expect(getStatusLabel("near")).toBe("Yakın")
    expect(getStatusLabel("absent")).toBe("Yok")
    expect(getStatusLabel("wrong")).toBe("Yanlış")
    expect(getStatusLabel("selected")).toBe("Seçili")
  })

  it("renders decorative icon with aria-hidden and sr-only status in corner variant", () => {
    const html = renderToStaticMarkup(
      React.createElement(StatusIndicator, { status: "present", variant: "corner" })
    )
    expect(html).toContain('aria-hidden="true"')
    expect(html).toContain("sr-only")
    expect(html).toContain("Yanlış yerde")
  })

  it("renders visible status pills with custom labels", () => {
    const html = renderToStaticMarkup(
      React.createElement(StatusIndicator, { status: "correct", label: "Bulundu", variant: "pill" })
    )
    expect(html).toContain("Bulundu")
    expect(html).toContain('aria-hidden="true"')
    expect(html).toContain("border-solid")
  })
})

describe("RoundProgressBar", () => {
  it("renders role=list with solid borders, icons, and accessible summaries", () => {
    const html = renderToStaticMarkup(
      React.createElement(RoundProgressBar, {
        currentIndex: 3,
        items: [
          { id: 0, status: "correct", points: 2 },
          { id: 1, status: "near", points: 1 },
          { id: 2, status: "wrong", points: 0 },
          { id: 3, status: "pending" },
        ],
      })
    )
    expect(html).toContain('role="list"')
    expect(html).toContain("Tur 1: Doğru (+2 puan)")
    expect(html).toContain("Tur 2: Yakın (+1 puan)")
    expect(html).toContain("Tur 3: Yanlış (0 puan)")
    expect(html).toContain("Tur 4: Mevcut tur")
    expect(html).toContain('aria-current="step"')
    expect(html.match(/\bborder-solid\b/g)).toHaveLength(4)
    expect(html).not.toMatch(/border-(dashed|dotted)/)
  })
})

describe("FilterGroup and FilterButton", () => {
  it("sets role=group, type=button, aria-pressed, and active non-color indicators", () => {
    const html = renderToStaticMarkup(
      React.createElement(FilterGroup, {
        label: "Zorluk filtresi",
        children: [
          React.createElement(FilterButton, { key: "easy", selected: true, children: "Kolay" }),
          React.createElement(FilterButton, { key: "hard", selected: false, children: "Zor" }),
        ],
      })
    )
    expect(html).toContain('role="group"')
    expect(html).toContain('aria-label="Zorluk filtresi"')
    expect(html).toContain('type="button"')
    expect(html).toContain('aria-pressed="true"')
    expect(html).toContain('aria-pressed="false"')
    expect(html).toContain("<svg")
  })
})

describe("WordleGrid and WordleKeyboard", () => {
  it("stacks status glyphs below evaluated letters and preserves their accessible text", () => {
    const html = renderToStaticMarkup(
      React.createElement(WordleGrid, {
        word: "ALEX",
        guesses: ["ALXE"],
        currentGuess: "",
        maxGuesses: 2,
      })
    )
    expect(html).toContain("border-solid border-emerald-300")
    expect(html).toContain("border-solid border-amber-200")
    expect(html).toContain("Doğru")
    expect(html).toContain("Yanlış yerde")
    expect(html).toContain("<svg")
    expect(html).toContain("flex-col")
    expect(html).not.toContain("absolute")
  })

  it("keeps a separate status glyph and accessible label for each letter in long names", () => {
    const html = renderToStaticMarkup(
      React.createElement(WordleGrid, {
        word: "ABCDEFGHIJKLMNOPQRSTUVWX",
        guesses: ["BACDEFGHIJKLMNOPQRSTUVWY"],
        currentGuess: "",
        maxGuesses: 1,
      })
    )
    expect(html.match(/<svg\b/g)).toHaveLength(24)
    expect(html).not.toContain("absolute")
    expect(html).toContain("border-solid border-emerald-300")
    expect(html).toContain("border-solid border-amber-200")
    expect(html).toContain("border-solid border-slate-300")
    expect(html).not.toMatch(/border-(dashed|dotted)/)
    expect(html).toContain("Doğru")
    expect(html).toContain("Yok")
  })

  it("keeps keyboard glyphs in a separate row and includes Turkish status in aria-labels", () => {
    const html = renderToStaticMarkup(
      React.createElement(WordleKeyboard, {
        word: "UMUT",
        guesses: ["ALUM"],
        onKeyPress: () => {},
      })
    )
    expect(html).toContain('aria-label="A harfi, kelimede yok"')
    expect(html).toContain('aria-label="U harfi, doğru yerde"')
    expect(html).toContain('aria-label="M harfi, yanlış yerde"')
    expect(html).toContain("row-start-2")
    expect(html).toContain("row-start-3")
    expect(html).toContain('aria-label="Sil"')
    expect(html).toContain(">Enter<")
    expect(html).toContain('aria-label="Enter, tahmini gönder"')
    expect(html).not.toContain('aria-label="Gönder"')
    expect(html).toContain("border-solid border-amber-200")
    expect(html).toContain("<svg")
  })
})

describe("Jersey card badges", () => {
  it("differentiates yellow and red cards with S/K marks and SVG title elements", () => {
    const html = renderToStaticMarkup(
      React.createElement(Jersey, {
        player: {
          id: 1,
          name: "VOLKAN DEMIREL",
          position: "GK",
          yellowCards: 1,
          redCards: 1,
        },
        team: "Fenerbahçe",
      })
    )
    expect(html).toContain("<title>Sarı kart</title>")
    expect(html).toContain("<title>Kırmızı kart</title>")
    expect(html).toContain(">S</text>")
    expect(html).toContain(">K</text>")
  })
})
