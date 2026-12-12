import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import * as cheerio from "cheerio"
import { describe, expect, it, vi } from "vitest"

;(globalThis as typeof globalThis & { React: typeof React }).React = React

vi.mock("next/font/local", () => ({
  default: () => ({ variable: "mock-font-var" }),
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))

import RootLayout from "@/app/layout"
import LandingPage from "@/app/page"
import Ilk11Page from "@/app/ilk11/page"
import { Ilk10GamePage } from "@/components/ilk10-game-page"
import { Ilk10QuestionReviewPage } from "@/components/ilk10-question-review-page"
import { GameShell } from "@/components/games/game-shell"
import { DuelloGame } from "@/components/games/duello-game"
import { PageShell } from "@/components/ui/page-shell"
import { SkipLink } from "@/components/ui/skip-link"

function assertCleanLandmarks(
  html: string,
  expected: { hasHeader: boolean; hasFooter: boolean }
) {
  const $ = cheerio.load(html)
  const mains = $("main")
  expect(mains.length).toBe(1)
  expect(mains.attr("id")).toBe("main-content")
  expect(mains.attr("tabindex")).toBe("-1")

  expect($("main header").length).toBe(0)
  expect($("main footer").length).toBe(0)
  expect($("header").length).toBe(expected.hasHeader ? 1 : 0)
  expect($("footer").length).toBe(expected.hasFooter ? 1 : 0)

  if (expected.hasHeader) {
    expect($("header").closest("article, aside, main, nav, section").length).toBe(0)
  }
  if (expected.hasFooter) {
    expect($("footer").closest("article, aside, main, nav, section").length).toBe(0)
  }

  return $
}

describe("SkipLink", () => {
  it("renders a Turkish skip link hidden with sr-only until focused at z-50 with ring token", () => {
    const html = renderToStaticMarkup(React.createElement(SkipLink))
    const $ = cheerio.load(html)
    const link = $("a")

    expect(link.length).toBe(1)
    expect(link.attr("href")).toBe("#main-content")
    expect(link.text()).toBe("Ana içeriğe geç")

    const classes = link.attr("class") ?? ""
    expect(classes).toContain("sr-only")
    expect(classes).toContain("focus:not-sr-only")
    expect(classes).toContain("focus:z-50")
    expect(classes).toContain("focus:ring-ring")
  })

  it("is mounted as the first focusable element inside body in RootLayout", () => {
    const html = renderToStaticMarkup(
      React.createElement(
        RootLayout,
        null,
        React.createElement(PageShell, {
          header: React.createElement(
            "header",
            null,
            React.createElement("a", { href: "/" }, "Ana Sayfa")
          ),
          children: React.createElement("p", null, "İçerik"),
        })
      )
    )
    const $ = cheerio.load(html)
    expect($("html").attr("lang")).toBe("tr")

    const focusables = $("body").find("a[href], button, input, select, textarea, [tabindex]:not([tabindex='-1'])")
    expect(focusables.length).toBeGreaterThanOrEqual(2)
    expect($(focusables[0]).attr("href")).toBe("#main-content")
    expect($(focusables[0]).text()).toBe("Ana içeriğe geç")
  })
})

describe("PageShell", () => {
  it("renders header, main#main-content, and footer as top-level siblings inside a non-landmark div", () => {
    const html = renderToStaticMarkup(
      React.createElement(PageShell, {
        overlay: React.createElement("div", { "data-testid": "overlay" }),
        header: React.createElement("header", null, "Üst Bar"),
        footer: React.createElement("footer", null, "Alt Bar"),
        dialogs: React.createElement("div", { "data-testid": "dialogs" }),
        children: React.createElement("p", null, "Oyun alanı"),
      })
    )
    const $ = assertCleanLandmarks(html, { hasHeader: true, hasFooter: true })
    const root = $("body").children().first()
    expect(root.prop("tagName")?.toLowerCase()).toBe("div")

    const mainClasses = $("main").attr("class") ?? ""
    expect(mainClasses).toContain("focus:outline-none")
    expect(mainClasses).toContain("scroll-mt-14")
    expect($("[data-testid='overlay']").closest("main").length).toBe(0)
    expect($("[data-testid='dialogs']").closest("main").length).toBe(0)
  })
})

describe("Public and staging route landmark structure", () => {
  it("renders LandingPage (/) with top-level banner, main, and contentinfo landmarks", () => {
    const html = renderToStaticMarkup(React.createElement(LandingPage))
    assertCleanLandmarks(html, { hasHeader: true, hasFooter: true })
  })

  it("renders /ilk11 with top-level main and contentinfo landmarks and preserves locked viewport", () => {
    const html = renderToStaticMarkup(React.createElement(Ilk11Page))
    const $ = assertCleanLandmarks(html, { hasHeader: false, hasFooter: true })
    const rootClasses = $("body").children().first().attr("class") ?? ""
    expect(rootClasses).toContain("min-h-screen")
    expect(rootClasses).toContain("overflow-y-auto")
  })

  it("renders /ilk10 with top-level banner, main, and contentinfo landmarks", () => {
    const html = renderToStaticMarkup(React.createElement(Ilk10GamePage))
    assertCleanLandmarks(html, { hasHeader: true, hasFooter: true })
  })

  it("renders GameShell (11 daily games) with top-level banner and main landmarks", () => {
    const html = renderToStaticMarkup(
      React.createElement(GameShell, {
        game: "kim",
        number: 42,
        rules: ["Kural 1"],
        finished: false,
        children: React.createElement("div", null, "Tahta"),
      })
    )
    assertCleanLandmarks(html, { hasHeader: true, hasFooter: false })
  })

  it("renders /duello with top-level banner and main landmarks", () => {
    const html = renderToStaticMarkup(React.createElement(DuelloGame))
    assertCleanLandmarks(html, { hasHeader: true, hasFooter: false })
  })

  it("renders Ilk10QuestionReviewPage with main#main-content and tabIndex=-1", () => {
    const html = renderToStaticMarkup(
      React.createElement(Ilk10QuestionReviewPage, {
        initialQuestions: [],
      })
    )
    assertCleanLandmarks(html, { hasHeader: false, hasFooter: false })
  })
})
