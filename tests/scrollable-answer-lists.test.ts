import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import * as cheerio from "cheerio"
import { describe, expect, it } from "vitest"
import { AllRoutes } from "@/components/games/kopru-game"
import { KesisimCellAnswersPanel } from "@/components/games/kesisim-game"
import { kopruTeams } from "@/lib/games/kopru"
import type { KopruPuzzle } from "@/lib/games/types"

;(globalThis as typeof globalThis & { React: typeof React }).React = React

describe("Scrollable game answer lists keyboard accessibility", () => {
  it("wraps Kopru AllRoutes list in a focusable named region while preserving native ul/li semantics", () => {
    const teams = kopruTeams({
      clubs: { 1: "Galatasaray", 2: "Fenerbahçe" },
      squads: [
        [1, 2010, 10, 11, 12],
        [1, 2011, 11, 20],
        [2, 2012, 12, 20],
      ],
    })
    const puzzle: KopruPuzzle = {
      a: { id: 10, name: "Player A" },
      b: { id: 20, name: "Player B" },
      route: [{ id: 11, name: "Player X" }],
    }

    const html = renderToStaticMarkup(React.createElement(AllRoutes, { puzzle, teams }))
    const $ = cheerio.load(html)

    const region = $('div[role="region"]')
    expect(region.length).toBe(1)
    expect(region.attr("tabindex")).toBe("0")
    expect(region.attr("class")).toContain("max-h-80")
    expect(region.attr("class")).toContain("overflow-y-auto")
    expect(region.attr("class")).toContain("rounded-lg")

    const labelledBy = region.attr("aria-labelledby")
    expect(labelledBy).toBeTruthy()
    const heading = $(`[id="${labelledBy}"]`)
    expect(heading.length).toBe(1)
    expect(heading.text()).toContain("En kısa yollar (2)")

    const list = region.children("ul")
    expect(list.length).toBe(1)
    expect(list.attr("role")).toBeUndefined()
    expect(list.children("li").length).toBe(2)
  })

  it("wraps Kesisim cell answers list in a focusable named region while preserving native ul/li semantics", () => {
    const names = new Map<number, string>([
      [1, "Burak Yılmaz"],
      [2, "Arda Turan"],
      [3, "Selçuk İnan"],
    ])

    const html = renderToStaticMarkup(
      React.createElement(KesisimCellAnswersPanel, {
        rowClub: { id: 1, name: "Galatasaray" },
        colClub: { id: 2, name: "Trabzonspor" },
        answers: [1, 2, 3],
        names,
        selectedPlayerId: 1,
      })
    )
    const $ = cheerio.load(html)

    const region = $('div[role="region"]')
    expect(region.length).toBe(1)
    expect(region.attr("tabindex")).toBe("0")
    expect(region.attr("class")).toContain("max-h-60")
    expect(region.attr("class")).toContain("overflow-y-auto")
    expect(region.attr("class")).toContain("rounded-lg")

    const labelledBy = region.attr("aria-labelledby")
    expect(labelledBy).toBeTruthy()
    const heading = $(`p[id="${labelledBy}"]`)
    expect(heading.length).toBe(1)
    expect(heading.text()).toContain("3 oyuncu")
    expect(heading.text()).toContain("Galatasaray × Trabzonspor")

    const list = region.children("ul")
    expect(list.length).toBe(1)
    expect(list.attr("role")).toBeUndefined()
    const items = list.children("li")
    expect(items.length).toBe(3)
    expect(items.map((_, el) => $(el).text()).get()).toEqual([
      "Arda Turan",
      "Burak Yılmaz",
      "Selçuk İnan",
    ])
    expect(items.eq(1).attr("class")).toContain("text-emerald-300")
  })
})
