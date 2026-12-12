import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import * as cheerio from "cheerio"
import { describe, expect, it } from "vitest"

// Components rely on Next.js automatic JSX runtime; expose React for Vitest's default classic transform.
;(globalThis as typeof globalThis & { React: typeof React }).React = React
import {
  buildIlk11PageHeading,
  buildPlayerCardLabel,
  buildPlayerCardSupplementaryLabel,
  buildWordleKeyLabel,
  buildWordleRowAnnouncement,
  buildWordleTileLabel,
  getPlayerStatCounts,
  shouldIgnoreWordleKeyDown,
} from "@/lib/ilk11-a11y"
import { PlayerCard } from "@/components/player-card"
import { Jersey } from "@/components/jersey"
import { WordleKeyboard } from "@/components/wordle-keyboard"
import { WordleGrid } from "@/components/wordle-grid"
import { Formation } from "@/components/formation"
import { DifficultySelectionModal } from "@/components/team-selection-modal"
import Home from "@/app/ilk11/page"
import type { PlayerData } from "@/types/game"

function makePlayer(overrides: Partial<PlayerData> = {}): PlayerData {
  return {
    id: 0,
    name: "MUSLERA",
    position: "GK",
    shirtNumber: 1,
    isCaptain: false,
    goals: 0,
    assists: 0,
    cards: 0,
    substitutions: 0,
    ...overrides,
  }
}

function getAccessibleButtonText(
  $: cheerio.CheerioAPI,
  button: cheerio.Cheerio<any>
): string {
  const ariaLabel = button.attr("aria-label")
  if (ariaLabel) return ariaLabel
  const clone = button.clone()
  clone.find("[aria-hidden='true']").remove()
  return clone.text().replace(/\s+/g, " ").trim()
}

describe("buildPlayerCardLabel", () => {
  it("starts with the visible length hint followed by position, finite shirt number, captain status, and single-count stats", () => {
    const player = makePlayer({
      name: "MAURO ICARDI",
      position: "ST",
      shirtNumber: 9,
      isCaptain: true,
      goals: 1,
      assists: 1,
      yellowCards: 1,
      redCards: 1,
      substitutions: 1,
    })

    expect(buildPlayerCardSupplementaryLabel(player)).toBe(
      "harf, ST, Forma 9, Kaptan, 1 gol, 1 asist, 1 sarı kart, 1 kırmızı kart, 1 değişiklik"
    )
    expect(buildPlayerCardLabel(player)).toBe(
      "5,6 harf, ST, Forma 9, Kaptan, 1 gol, 1 asist, 1 sarı kart, 1 kırmızı kart, 1 değişiklik"
    )
  })

  it("applies legacy cards fallback when yellowCards and redCards are undefined", () => {
    const oneCard = makePlayer({ cards: 1, yellowCards: undefined, redCards: undefined })
    expect(getPlayerStatCounts(oneCard)).toEqual({
      goals: 0,
      assists: 0,
      yellowCards: 1,
      redCards: 0,
      substitutions: 0,
    })
    expect(buildPlayerCardLabel(oneCard)).toContain("1 sarı kart")
    expect(buildPlayerCardLabel(oneCard)).not.toContain("kırmızı kart")

    const twoCards = makePlayer({ cards: 2, yellowCards: undefined, redCards: undefined })
    expect(getPlayerStatCounts(twoCards)).toEqual({
      goals: 0,
      assists: 0,
      yellowCards: 1,
      redCards: 1,
      substitutions: 0,
    })
    expect(buildPlayerCardLabel(twoCards)).toContain("1 sarı kart, 1 kırmızı kart")

    const coloredOverride = makePlayer({ cards: 2, yellowCards: 2, redCards: 0 })
    expect(getPlayerStatCounts(coloredOverride)).toEqual({
      goals: 0,
      assists: 0,
      yellowCards: 2,
      redCards: 0,
      substitutions: 0,
    })
    expect(buildPlayerCardLabel(coloredOverride)).toContain("2 sarı kart")
    expect(buildPlayerCardLabel(coloredOverride)).not.toContain("kırmızı kart")
  })

  it("handles solved, failed, in-progress, and missing shirtNumber states without stray commas", () => {
    const player = makePlayer({
      name: "VAN-BRONCKHORST",
      position: "LB",
      shirtNumber: null,
    })

    expect(buildPlayerCardLabel(player)).toBe("3-11 harf, LB")
    expect(
      buildPlayerCardLabel(player, { guesses: ["AAAAAAAAAAAAAA"], isComplete: false })
    ).toBe("3-11 harf, LB, 1 tahmin")
    expect(
      buildPlayerCardLabel(player, {
        guesses: ["AAAAAAAAAAAAAA", "VANBRONCKHORST"],
        isComplete: true,
      })
    ).toBe("VAN-BRONCKHORST, Çözüldü, LB, 2 tahmin")
    expect(
      buildPlayerCardLabel(player, {
        guesses: Array(8).fill("AAAAAAAAAAAAAA"),
        isComplete: false,
      })
    ).toBe("VAN-BRONCKHORST, Bulunamadı, LB, 8 tahmin")

    const minimalPlayer = makePlayer({
      name: "MUSLERA",
      position: "",
      shirtNumber: undefined,
    })
    expect(buildPlayerCardLabel(minimalPlayer)).toBe("7 harf")
    expect(buildPlayerCardLabel(minimalPlayer, { guesses: [], isComplete: true })).toBe(
      "MUSLERA, Çözüldü"
    )
  })
})

describe("PlayerCard and Jersey accessibility markup", () => {
  it("omits aria-label on PlayerCard button and composes accessible text from visible label and sr-only context", () => {
    const player = makePlayer({
      name: "MAURO ICARDI",
      position: "ST",
      shirtNumber: 9,
      isCaptain: true,
      goals: 1,
    })
    const html = renderToStaticMarkup(
      React.createElement(PlayerCard, {
        player,
        onClick: () => {},
        team: "Galatasaray",
      })
    )
    const $ = cheerio.load(html)
    const button = $("button")
    expect(button.length).toBe(1)
    expect(button.attr("aria-label")).toBeUndefined()

    const svg = $("svg")
    expect(svg.attr("aria-hidden")).toBe("true")
    expect(svg.attr("focusable")).toBe("false")

    expect($("div[aria-hidden='true']").length).toBe(0)
    expect(button.find("span.sr-only").text()).toBe(" harf, ST, Forma 9, Kaptan, 1 gol")
    expect(getAccessibleButtonText($, button)).toBe(buildPlayerCardLabel(player))
  })

  it("exposes revealed player name first with clean separator before sr-only status", () => {
    const player = makePlayer({
      name: "MAURO ICARDI",
      position: "ST",
      shirtNumber: 9,
    })
    const solvedState = { guesses: ["MAUROICARDI"], isComplete: true }
    const html = renderToStaticMarkup(
      React.createElement(PlayerCard, {
        player,
        state: solvedState,
        onClick: () => {},
        team: "Galatasaray",
      })
    )
    const $ = cheerio.load(html)
    const button = $("button")
    expect(button.attr("aria-label")).toBeUndefined()
    expect(button.find("span.sr-only").text()).toBe(", Çözüldü, ST, Forma 9, 1 tahmin")
    expect(getAccessibleButtonText($, button)).toBe(buildPlayerCardLabel(player, solvedState))
  })

  it("renders Jersey directly with aria-hidden SVG and exposed bottom label", () => {
    const html = renderToStaticMarkup(
      React.createElement(Jersey, {
        player: makePlayer(),
        team: "Galatasaray",
      })
    )
    const $ = cheerio.load(html)
    expect($("svg").attr("aria-hidden")).toBe("true")
    expect($("svg").attr("focusable")).toBe("false")
    expect($("div[aria-hidden='true']").length).toBe(0)
    expect($("div > div span").text()).toBe("7")
  })
})

describe("WordleKeyboard and WordleDialog keyboard accessibility", () => {
  it("renders all 28 keys as tabbable buttons with focus-visible rings and localized status labels", () => {
    const html = renderToStaticMarkup(
      React.createElement(WordleKeyboard, {
        word: "HAGI",
        guesses: ["HALE"],
        onKeyPress: () => {},
      })
    )
    const $ = cheerio.load(html)
    const buttons = $("button")
    expect(buttons.length).toBe(28)

    buttons.each((_, el) => {
      const btn = $(el)
      expect(btn.attr("tabindex")).toBeUndefined()
      expect(btn.attr("class")).toContain("focus-visible:ring-2")
      expect(btn.attr("aria-label")).toBeTruthy()
    })

    expect($("button[aria-label='H harfi, doğru yerde']").length).toBe(1)
    expect($("button[aria-label='A harfi, doğru yerde']").length).toBe(1)
    expect($("button[aria-label='L harfi, kelimede yok']").length).toBe(1)
    expect($("button[aria-label='E harfi, kelimede yok']").length).toBe(1)
    expect($("button[aria-label='G harfi']").length).toBe(1)
    expect($("button[aria-label='Sil']").length).toBe(1)
    expect($("button[aria-label='Enter, tahmini gönder']").length).toBe(1)
  })

  it("formats present key status in Turkish", () => {
    expect(buildWordleKeyLabel("G", "present")).toBe("G harfi, yanlış yerde")
  })

  it("ignores Enter and Space keydown when target is an interactive control to prevent double-firing", () => {
    const interactiveSelector = 'button, a, input, textarea, select, [role="button"]'
    const buttonTarget = {
      tagName: "BUTTON",
      closest: (selector: string) => (selector === interactiveSelector ? ({} as Element) : null),
    } as unknown as EventTarget
    const childInsideButton = {
      tagName: "SPAN",
      closest: (selector: string) => (selector === interactiveSelector ? ({} as Element) : null),
    } as unknown as EventTarget
    const linkTarget = {
      tagName: "A",
      closest: (selector: string) => (selector === interactiveSelector ? ({} as Element) : null),
    } as unknown as EventTarget
    const divTarget = {
      tagName: "DIV",
      closest: () => null,
    } as unknown as EventTarget

    expect(shouldIgnoreWordleKeyDown({ key: "Enter", target: buttonTarget })).toBe(true)
    expect(shouldIgnoreWordleKeyDown({ key: " ", target: buttonTarget })).toBe(true)
    expect(shouldIgnoreWordleKeyDown({ key: "Enter", target: childInsideButton })).toBe(true)
    expect(shouldIgnoreWordleKeyDown({ key: "Enter", target: linkTarget })).toBe(true)
    expect(shouldIgnoreWordleKeyDown({ key: "Enter", target: divTarget })).toBe(false)
    expect(shouldIgnoreWordleKeyDown({ key: " ", target: divTarget })).toBe(false)
    expect(shouldIgnoreWordleKeyDown({ key: "A", target: buttonTarget })).toBe(false)
    expect(shouldIgnoreWordleKeyDown({ key: "Backspace", target: buttonTarget })).toBe(false)
  })
})

describe("WordleGrid semantics and live announcements", () => {
  it("exposes row groups, tile evaluation aria-labels, and polite live region", () => {
    const html = renderToStaticMarkup(
      React.createElement(WordleGrid, {
        word: "HAGI",
        guesses: ["HAIG"],
        currentGuess: "HA",
        maxGuesses: 8,
      })
    )
    const $ = cheerio.load(html)

    const liveRegion = $("[aria-live='polite']")
    expect(liveRegion.length).toBe(1)
    expect(liveRegion.attr("role")).toBe("status")

    const rowGroups = $("[role='group']")
    expect(rowGroups.length).toBe(8)
    expect($(rowGroups[0]).attr("aria-label")).toBe("Tahmin 1")
    expect($(rowGroups[1]).attr("aria-label")).toBe("Tahmin 2")

    const firstRowTiles = $(rowGroups[0]).find("[role='img']")
    expect(firstRowTiles.length).toBe(4)
    expect($(firstRowTiles[0]).attr("aria-label")).toBe("H, doğru yerde")
    expect($(firstRowTiles[1]).attr("aria-label")).toBe("A, doğru yerde")
    expect($(firstRowTiles[2]).attr("aria-label")).toBe("I, yanlış yerde")
    expect($(firstRowTiles[3]).attr("aria-label")).toBe("G, yanlış yerde")

    const secondRowTiles = $(rowGroups[1]).find("[role='img']")
    expect($(secondRowTiles[0]).attr("aria-label")).toBe("H, girildi")
    expect($(secondRowTiles[1]).attr("aria-label")).toBe("A, girildi")
    expect($(secondRowTiles[2]).attr("aria-label")).toBe("Boş")
    expect($(secondRowTiles[3]).attr("aria-label")).toBe("Boş")
  })

  it("builds concise Turkish tile labels and row announcements", () => {
    expect(buildWordleTileLabel("X", "absent")).toBe("X, kelimede yok")
    expect(buildWordleTileLabel("", "empty")).toBe("Boş")
    expect(buildWordleRowAnnouncement("HAGI", "HAIG", 1)).toBe(
      "Tahmin 1: H, doğru yerde; A, doğru yerde; I, yanlış yerde; G, yanlış yerde"
    )
  })
})

describe("Formation focus order and /ilk11 heading semantics", () => {
  it("places top toolbar buttons before all 11 player cards in DOM order", () => {
    const players: PlayerData[] = Array.from({ length: 11 }, (_, i) =>
      makePlayer({
        id: i,
        name: `PLAYER${i + 1}`,
        position: i === 0 ? "GK" : "CM",
        shirtNumber: i + 1,
      })
    )

    const html = renderToStaticMarkup(
      React.createElement(Formation, {
        formation: "4-4-2",
        players,
        game: "Galatasaray 2-1 Fenerbahçe",
        team: "Galatasaray",
        gameId: 1,
        gameDate: "2026-01-01",
        difficulty: "easy",
      })
    )
    const $ = cheerio.load(html)
    const buttons = $("button")
    const labels = buttons
      .map((_, el) => getAccessibleButtonText($, $(el)))
      .get()

    expect(labels.slice(0, 3)).toEqual([
      "Maç bilgisi",
      "Skor tablosu",
      "Sonuçları paylaş",
    ])
    expect(labels.length).toBe(14)
    expect(buttons.eq(3).attr("aria-label")).toBeUndefined()
    expect(labels[3]).toContain("harf")
    expect(labels[3]).toContain("Forma ")
  })

  it("renders exactly one h1 on initial /ilk11 difficulty selection state and formats gameplay headings", () => {
    const pageHtml = renderToStaticMarkup(React.createElement(Home))
    const $page = cheerio.load(pageHtml)
    expect($page("main h1").length).toBe(1)
    expect($page("main h1").text().trim()).toBe("İlk 11!")

    const modalHtml = renderToStaticMarkup(
      React.createElement(DifficultySelectionModal, { onSelect: () => {} })
    )
    const $modal = cheerio.load(modalHtml)
    expect($modal("h1").length).toBe(1)

    expect(buildIlk11PageHeading()).toBe("İlk 11")
    expect(
      buildIlk11PageHeading({
        team: "Galatasaray",
        game: "Galatasaray 2-1 Fenerbahçe",
      })
    ).toBe("İlk 11 - Galatasaray - Galatasaray 2-1 Fenerbahçe")
  })
})
