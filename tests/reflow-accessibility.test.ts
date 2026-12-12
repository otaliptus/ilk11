import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import * as cheerio from "cheerio"
import { describe, expect, it } from "vitest"

;(globalThis as typeof globalThis & { React: typeof React }).React = React

import { GameFooter } from "@/components/ui/game-footer"
import { Formation } from "@/components/formation"
import { KimGuessCard } from "@/components/games/kim-game"
import Home from "@/app/ilk11/page"
import type { PlayerData } from "@/types/game"

function makePlayer(id: number): PlayerData {
  return {
    id,
    name: `PLAYER${id + 1}`,
    position: id === 0 ? "GK" : "CM",
    shirtNumber: id + 1,
    isCaptain: false,
    goals: 0,
    assists: 0,
    cards: 0,
    substitutions: 0,
  }
}

describe("GameFooter WCAG reflow and target size", () => {
  it("renders a wrapping flex container with min-h-6 on all links for ilk11", () => {
    const html = renderToStaticMarkup(React.createElement(GameFooter, { currentGame: "ilk11" }))
    const $ = cheerio.load(html)
    const wrapper = $("footer > div")
    expect(wrapper.attr("class")).toContain("flex-wrap")
    expect(wrapper.attr("class")).toContain("justify-center")

    const links = $("footer a")
    expect(links.length).toBe(4)
    const labels = links.map((_, el) => $(el).text().replace(/\s+/g, " ").trim()).get()
    expect(labels).toEqual(["Ana Sayfa", "10İlk10", "otaliptus/ilk11", "@otaliptus"])

    links.each((_, el) => {
      const cls = $(el).attr("class") ?? ""
      expect(cls).toContain("min-h-6")
      expect(cls).toContain("py-1")
    })
  })

  it("links to İlk11 when rendered on ilk10", () => {
    const html = renderToStaticMarkup(React.createElement(GameFooter, { currentGame: "ilk10" }))
    const $ = cheerio.load(html)
    const hrefs = $("footer a")
      .map((_, el) => $(el).attr("href"))
      .get()
    expect(hrefs).toContain("/ilk11")
    expect($("footer").text()).toContain("İlk11")
  })
})

describe("/ilk11 vertical scroll and Formation pitch reflow", () => {
  it("uses min-h-screen and overflow-y-auto without h-screen or overflow-hidden on the page shell", () => {
    const html = renderToStaticMarkup(React.createElement(Home))
    const $ = cheerio.load(html)
    const mainClasses = ($("main").parent().attr("class") ?? "").split(/\s+/)
    expect(mainClasses).toContain("min-h-screen")
    expect(mainClasses).toContain("overflow-y-auto")
    expect(mainClasses).not.toContain("h-screen")
    expect(mainClasses).not.toContain("overflow-hidden")
  })

  it("clips decorative pitch layers while leaving outer pitch container and players grid unclipped", () => {
    const players = Array.from({ length: 11 }, (_, i) => makePlayer(i))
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
    const outer = $("body > div").first()
    const outerClass = outer.attr("class") ?? ""
    expect(outerClass).not.toContain("overflow-hidden")
    expect(outerClass).not.toContain("h-full")

    const decorativeLayer = outer.children("div").first()
    expect(decorativeLayer.attr("class")).toContain("overflow-hidden")
    expect(decorativeLayer.find("svg").length).toBe(1)
  })
})

describe("KimGuessCard mobile reflow and semantics", () => {
  it("renders accessible heading, definition-list pairs for all 8 fields, and status sr-only labels without overflow-hidden", () => {
    const html = renderToStaticMarkup(
      React.createElement(KimGuessCard, {
        name: "Fernando Muslera",
        row: {
          first: 2011,
          last: 2024,
          goals: 2,
          apps: 437,
          nat: "Uruguay",
          flag: "🇺🇾",
          group: 0,
          clubs: [141],
        },
        mark: {
          correct: false,
          nat: false,
          group: false,
          clubs: [],
          first: "up",
          last: "equal",
          teams: "equal",
          goals: "equal",
          apps: "down",
        },
      })
    )
    const $ = cheerio.load(html)
    expect($("article h2").text().trim()).toBe("Fernando Muslera")

    const labels = $("dl dt")
      .map((_, el) => $(el).text().trim())
      .get()
    expect(labels).toEqual([
      "Uyruk",
      "Mevki",
      "İlk sezon",
      "Son sezon",
      "Takım sayısı",
      "Gol",
      "Maç",
      "Ortak kulüp",
    ])

    expect($("dl dd").length).toBe(8)
    expect($("article").text()).toContain("Kaleci")
    expect($("article").text()).toContain("2011/12")
    expect($("article").text()).toContain("↑")
    expect($("article").text()).toContain("2024/25")
    expect($("article").text()).toContain("437")
    expect($("article").text()).toContain("↓")
    expect($("article").text()).toContain("Ortak kulüp yok")
    expect($(".sr-only").text()).toContain("daha yüksek")
    expect($(".sr-only").text()).toContain("daha düşük")
    expect($(".sr-only").text()).toContain("doğru")
    expect(html).not.toContain("overflow-hidden")
  })
})
