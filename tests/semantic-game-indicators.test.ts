import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import * as cheerio from "cheerio"
import { describe, expect, it } from "vitest"
import { StatusIndicator, StatusGlyph, getStatusLabel, getStatusMeta } from "@/components/ui/status-indicator"
import { LivesIndicator } from "@/components/ui/lives-indicator"
import { GameOutcomeBanner } from "@/components/ui/game-outcome-banner"
import { MeterBar } from "@/components/ui/meter-bar"
import { Countdown, LastRound, Scoreboard, UsedPicks } from "@/components/games/duello-game"
import type { DuelloRound, DuelloView } from "@/lib/games/duello"

;(globalThis as typeof globalThis & { React: typeof React }).React = React

describe("StatusIndicator outcome and warning kinds", () => {
  it("exposes Turkish labels and solid borders for win, loss, overflow, and urgent", () => {
    expect(getStatusLabel("win")).toBe("Bildin")
    expect(getStatusLabel("loss")).toBe("Bilemedin")
    expect(getStatusLabel("overflow")).toBe("Hedef aşıldı")
    expect(getStatusLabel("urgent")).toBe("Son saniyeler")

    expect(getStatusMeta("win").borderClass).toContain("border-solid")
    expect(getStatusMeta("loss").borderClass).toContain("border-solid")
    expect(getStatusMeta("overflow").borderClass).toContain("border-solid")
    expect(getStatusMeta("urgent").borderClass).toContain("border-solid")
  })

  it("renders inline StatusIndicator with decorative glyph and visible Turkish text", () => {
    const correctHtml = renderToStaticMarkup(
      React.createElement(StatusIndicator, { status: "correct", variant: "inline" })
    )
    const $c = cheerio.load(correctHtml)
    expect($c("svg").attr("aria-hidden")).toBe("true")
    expect($c.text()).toContain("Doğru")

    const wrongHtml = renderToStaticMarkup(
      React.createElement(StatusIndicator, { status: "wrong", variant: "inline" })
    )
    const $w = cheerio.load(wrongHtml)
    expect($w("svg").attr("aria-hidden")).toBe("true")
    expect($w.text()).toContain("Yanlış")
  })
})

describe("LivesIndicator", () => {
  it("renders role=img with Turkish aria-label, aria-hidden hearts, lost markers, and numeric pill", () => {
    const html = renderToStaticMarkup(
      React.createElement(LivesIndicator, { remaining: 3, max: 5 })
    )
    const $ = cheerio.load(html)

    const root = $('[role="img"]')
    expect(root.length).toBe(1)
    expect(root.attr("aria-label")).toBe("5 candan 3 kaldı")
    expect(root.text()).toContain("3/5 Can")

    const hearts = $("svg")
    expect(hearts.length).toBe(5)
    hearts.each((_, el) => {
      expect($(el).attr("aria-hidden")).toBe("true")
    })

    expect($('[data-life-state="active"]').length).toBe(3)
    expect($('[data-life-state="lost"]').length).toBe(2)
    // Lost hearts include a crossed diagonal marker span
    expect($('[data-life-state="lost"] span[aria-hidden="true"]').length).toBe(2)
  })

  it("clamps out-of-range remaining values safely", () => {
    const htmlLow = renderToStaticMarkup(
      React.createElement(LivesIndicator, { remaining: -2, max: 5 })
    )
    expect(htmlLow).toContain('aria-label="5 candan 0 kaldı"')
    expect(htmlLow).toContain("0/5 Can")

    const htmlHigh = renderToStaticMarkup(
      React.createElement(LivesIndicator, { remaining: 9, max: 5 })
    )
    expect(htmlHigh).toContain('aria-label="5 candan 5 kaldı"')
    expect(htmlHigh).toContain("5/5 Can")
  })
})

describe("GameOutcomeBanner", () => {
  it("renders win banner with Bildin pill, solid border, check glyph, and polite live status", () => {
    const html = renderToStaticMarkup(
      React.createElement(GameOutcomeBanner, { outcome: "win", answer: "Alex de Souza" })
    )
    const $ = cheerio.load(html)
    const live = $('[role="status"]')
    expect(live.length).toBe(1)
    expect(live.attr("aria-live")).toBe("polite")
    expect(live.attr("class")).toContain("border-solid")
    expect(live.text()).toContain("Bildin")
    expect(live.text()).toContain("Alex de Souza")
    expect($("svg").attr("aria-hidden")).toBe("true")
  })

  it("renders loss banner with Bilemedin pill, solid border, cross glyph, and answer", () => {
    const html = renderToStaticMarkup(
      React.createElement(GameOutcomeBanner, { outcome: "loss", answer: "Fenerbahçe" })
    )
    const $ = cheerio.load(html)
    const live = $('[role="status"]')
    expect(live.length).toBe(1)
    expect(live.attr("class")).toContain("border-solid")
    expect(live.text()).toContain("Bilemedin")
    expect(live.text()).toContain("Fenerbahçe")
    expect($("svg").attr("aria-hidden")).toBe("true")
  })
})

describe("MeterBar", () => {
  it("renders progressbar semantics with aria-valuemin, aria-valuemax, aria-valuenow, and aria-valuetext", () => {
    const html = renderToStaticMarkup(
      React.createElement(MeterBar, {
        value: 60,
        min: 0,
        max: 100,
        label: "Hedef ilerlemesi",
        valueText: "60 / 100",
        status: "normal",
      })
    )
    const $ = cheerio.load(html)
    const bar = $('[role="progressbar"]')
    expect(bar.length).toBe(1)
    expect(bar.attr("aria-label")).toBe("Hedef ilerlemesi")
    expect(bar.attr("aria-valuemin")).toBe("0")
    expect(bar.attr("aria-valuemax")).toBe("100")
    expect(bar.attr("aria-valuenow")).toBe("60")
    expect(bar.attr("aria-valuetext")).toBe("60 / 100")
    expect(bar.attr("class")).toContain("border-solid")
    expect(html).not.toContain("Hedef aşıldı")
  })

  it("renders overflow warning pill, solid border, and clamped aria-valuenow when value exceeds max", () => {
    const html = renderToStaticMarkup(
      React.createElement(MeterBar, {
        value: 125,
        min: 0,
        max: 100,
        label: "Hedef ilerlemesi",
        valueText: "125 / 100, hedef aşıldı",
        status: "overflow",
        warningLabel: "Hedef aşıldı",
      })
    )
    const $ = cheerio.load(html)
    const bar = $('[role="progressbar"]')
    expect(bar.attr("aria-valuenow")).toBe("100")
    expect(bar.attr("aria-valuetext")).toBe("125 / 100, hedef aşıldı")
    expect(bar.attr("class")).toContain("border-solid")
    expect(html).toContain("Hedef aşıldı")
    expect($("svg").attr("aria-hidden")).toBe("true")
  })
})

describe("Duello Scoreboard, LastRound, and Countdown", () => {
  const names = {
    player: (id: number) => (id === 10 ? "Alex de Souza" : "Fernando Muslera"),
    team: (id: number | null) => (id === 1 ? "Fenerbahçe" : id === 2 ? "Galatasaray" : "—"),
  }

  const baseView: DuelloView = {
    mode: "superlig",
    phase: "guess",
    seats: [
      { name: "Ali", ready: true, online: true },
      { name: "Veli", ready: true, online: true },
    ],
    you: 0,
    score: [1, 0],
    used: [[1], [2]],
    guessed: [[], []],
    round: {
      number: 2,
      teams: [1, 2],
      picked: [true, true],
      guesses: [
        { player: 10, ok: false },
        { player: 20, ok: true },
      ],
      deadline: Date.now() + 10_000,
    },
    last: null,
    result: null,
    notice: null,
    rejected: null,
    watchers: 0,
    now: Date.now(),
  }

  it("renders StatusIndicator inline labels and glyphs for guesses in Scoreboard", () => {
    const html = renderToStaticMarkup(React.createElement(Scoreboard, { view: baseView, names }))
    const $ = cheerio.load(html)
    expect(html).toContain("Alex de Souza")
    expect(html).toContain("Yanlış")
    expect(html).toContain("Fernando Muslera")
    expect(html).toContain("Doğru")
    expect($("svg[aria-hidden='true']").length).toBeGreaterThanOrEqual(2)
  })

  it("renders StatusIndicator inline labels and glyphs for guesses in LastRound", () => {
    const round: DuelloRound = {
      number: 1,
      teams: [1, 2],
      guesses: [
        { player: 10, ok: true },
        { player: 20, ok: false },
      ],
      deadline: null,
      winner: 0,
      answers: [10],
    }
    const html = renderToStaticMarkup(
      React.createElement(LastRound, { view: baseView, round, names })
    )
    const $ = cheerio.load(html)
    expect(html).toContain("Alex de Souza")
    expect(html).toContain("Doğru")
    expect(html).toContain("Fernando Muslera")
    expect(html).toContain("Yanlış")
    expect($("svg[aria-hidden='true']").length).toBeGreaterThanOrEqual(2)
    const answers = $("[role=region][tabindex='0']")
    expect(answers.attr("aria-labelledby")).toBe($("p[id]").attr("id"))
    expect(answers.find("ul li")).toHaveLength(round.answers.length)
  })

  it("renders Countdown with MeterBar progressbar, role=timer aria-live=off, and urgent pill when left <= 5", () => {
    const urgentDeadline = Date.now() + 4_000
    const urgentHtml = renderToStaticMarkup(
      React.createElement(Countdown, {
        deadline: urgentDeadline,
        offset: { current: 0 },
        total: 30,
      })
    )
    const $u = cheerio.load(urgentHtml)
    const bar = $u('[role="progressbar"]')
    expect(bar.length).toBe(1)
    expect(bar.attr("aria-label")).toBe("Kalan süre")
    expect(bar.attr("aria-valuemin")).toBe("0")
    expect(bar.attr("aria-valuemax")).toBe("30")
    expect(bar.attr("class")).toContain("border-solid")

    const timer = $u('[role="timer"]')
    expect(timer.length).toBe(1)
    expect(timer.attr("aria-live")).toBe("off")
    expect(urgentHtml).toContain("Son saniyeler")

    const normalDeadline = Date.now() + 20_000
    const normalHtml = renderToStaticMarkup(
      React.createElement(Countdown, {
        deadline: normalDeadline,
        offset: { current: 0 },
        total: 30,
      })
    )
    const $n = cheerio.load(normalHtml)
    expect($n('[role="progressbar"]').attr("class")).toContain("border-solid")
    expect($n('[role="timer"]').attr("aria-live")).toBe("off")
    expect(normalHtml).not.toContain("Son saniyeler")
  })

  it("renders Takım × Ülke role-aware Scoreboard and LastRound labels without colliding team and nation IDs", () => {
    const ulkeNames = {
      ...names,
      nation: (id: number | null) => (id === 1 ? "Brezilya" : id === 2 ? "Uruguay" : "—"),
    }
    const ulkeView: DuelloView = {
      ...baseView,
      mode: "ulke",
      phase: "pick",
      used: [[1], []],
      usedNations: [[], [1]],
      round: {
        number: 2,
        teams: [null, null],
        picked: [true, false],
        guesses: [null, null],
        deadline: null,
      },
    }
    const boardHtml = renderToStaticMarkup(React.createElement(Scoreboard, { view: ulkeView, names: ulkeNames }))
    expect(boardHtml).toContain("Ülke seçti")
    expect(boardHtml).toContain("Takım seçiyor")
    const historyHtml = renderToStaticMarkup(React.createElement(UsedPicks, { view: ulkeView, names: ulkeNames }))
    expect(boardHtml).not.toContain("Fenerbahçe")
    expect(historyHtml).toContain("Fenerbahçe")
    expect(historyHtml).toContain("Brezilya")

    const lastRound: DuelloRound = {
      number: 1,
      teams: [1, 2],
      guesses: [{ player: 20, ok: true }, null],
      deadline: null,
      winner: 0,
      answers: [20],
    }
    const lastHtml = renderToStaticMarkup(
      React.createElement(LastRound, { view: ulkeView, round: lastRound, names: ulkeNames })
    )
    expect(lastHtml).toContain("Fenerbahçe × Uruguay")
    expect(lastHtml).toContain("Geçerli oyuncular (1)")

    const pickTimeoutRound: DuelloRound = {
      number: 1,
      teams: [1, null],
      guesses: [null, null],
      deadline: null,
      winner: 0,
      reason: "pick",
      answers: [],
    }
    const timeoutHtml = renderToStaticMarkup(
      React.createElement(LastRound, { view: ulkeView, round: pickTimeoutRound, names: ulkeNames })
    )
    expect(timeoutHtml).toContain("Veli ülke seçmedi · Ali aldı")
  })
})

describe("StatusGlyph for Alfabe letter states", () => {
  it("renders decorative icons with aria-hidden for correct and selected states", () => {
    const html = renderToStaticMarkup(
      React.createElement(
        "div",
        null,
        React.createElement(StatusGlyph, { status: "correct", size: "xs" }),
        React.createElement(StatusGlyph, { status: "selected", size: "xs" })
      )
    )
    const $ = cheerio.load(html)
    expect($("svg").length).toBe(2)
    $("svg").each((_, el) => {
      expect($(el).attr("aria-hidden")).toBe("true")
    })
  })
})
