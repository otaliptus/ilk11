import fs from "node:fs"
import path from "node:path"
import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"

;(globalThis as { React?: typeof React }).React = React
import {
  LiveAnnouncerProvider,
  scheduleLiveAnnouncement,
  type AnnouncementScheduler,
} from "@/components/live-announcer"
import { StatusMessage } from "@/components/ui/status-message"
import { GameShell } from "@/components/games/game-shell"
import { ResultPanel } from "@/components/games/result-panel"
import { LeaderboardSubmit } from "@/components/leaderboard-submit"

describe("LiveAnnouncerProvider", () => {
  it("renders persistent polite and assertive sr-only live regions", () => {
    const html = renderToStaticMarkup(
      React.createElement(LiveAnnouncerProvider, null, React.createElement("div", null, "App"))
    )

    expect(html).toContain('role="status"')
    expect(html).toContain('aria-live="polite"')
    expect(html).toContain('aria-atomic="true"')
    expect(html).toContain('data-live-announcer="polite"')

    expect(html).toContain('role="alert"')
    expect(html).toContain('aria-live="assertive"')
    expect(html).toContain('data-live-announcer="assertive"')
    expect(html).toContain('class="sr-only"')
  })

  it("clears text before reinserting on the next frame for repeated identical announcements", () => {
    const updates: string[] = []
    const callbacks = new Map<number, () => void>()
    let nextId = 1
    const scheduler: AnnouncementScheduler = {
      schedule: (cb) => {
        const id = nextId++
        callbacks.set(id, cb)
        return id
      },
      cancel: (id) => {
        callbacks.delete(id)
      },
    }
    const pendingRef = { current: null as number | null }

    // First announcement
    scheduleLiveAnnouncement("Kopyalandı", (v) => updates.push(v), pendingRef, scheduler)
    expect(updates).toEqual([""])
    expect(callbacks.size).toBe(1)

    const [firstId, firstCb] = Array.from(callbacks.entries())[0]
    callbacks.delete(firstId)
    firstCb()
    expect(updates).toEqual(["", "Kopyalandı"])

    // Repeated identical announcement
    scheduleLiveAnnouncement("Kopyalandı", (v) => updates.push(v), pendingRef, scheduler)
    expect(updates).toEqual(["", "Kopyalandı", ""])
    expect(callbacks.size).toBe(1)

    const [secondId, secondCb] = Array.from(callbacks.entries())[0]
    callbacks.delete(secondId)
    secondCb()
    expect(updates).toEqual(["", "Kopyalandı", "", "Kopyalandı"])
  })

  it("cancels a superseded pending frame and ignores empty messages", () => {
    const updates: string[] = []
    const callbacks = new Map<number, () => void>()
    let nextId = 1
    const scheduler: AnnouncementScheduler = {
      schedule: (cb) => {
        const id = nextId++
        callbacks.set(id, cb)
        return id
      },
      cancel: (id) => {
        callbacks.delete(id)
      },
    }
    const pendingRef = { current: null as number | null }

    scheduleLiveAnnouncement("   ", (v) => updates.push(v), pendingRef, scheduler)
    expect(updates).toEqual([])
    expect(callbacks.size).toBe(0)

    scheduleLiveAnnouncement("İlk mesaj", (v) => updates.push(v), pendingRef, scheduler)
    scheduleLiveAnnouncement("İkinci mesaj", (v) => updates.push(v), pendingRef, scheduler)
    expect(callbacks.size).toBe(1)

    const [, cb] = Array.from(callbacks.entries())[0]
    cb()
    expect(updates).toEqual(["", "", "İkinci mesaj"])
  })
})

describe("StatusMessage", () => {
  it("maps variant='status' to role='status' and polite live region", () => {
    const html = renderToStaticMarkup(
      React.createElement(StatusMessage, { variant: "status", className: "text-sm" }, "Yükleniyor...")
    )
    expect(html).toContain('role="status"')
    expect(html).toContain('aria-live="polite"')
    expect(html).toContain('aria-atomic="true"')
    expect(html).toContain('class="text-sm"')
    expect(html).toContain("Yükleniyor...")
  })

  it("maps variant='alert' to role='alert' and assertive live region", () => {
    const html = renderToStaticMarkup(
      React.createElement(StatusMessage, { variant: "alert", as: "p", className: "text-red-400" }, "Hata oluştu")
    )
    expect(html).toMatch(/^<p /)
    expect(html).toContain('role="alert"')
    expect(html).toContain('aria-live="assertive"')
    expect(html).toContain('aria-atomic="true"')
    expect(html).toContain("Hata oluştu")
  })

  it("stays mounted with sr-only when empty unless preserveSpace is true", () => {
    const collapsed = renderToStaticMarkup(
      React.createElement(StatusMessage, { variant: "alert", className: "mt-1 text-red-400" }, null)
    )
    expect(collapsed).toContain('role="alert"')
    expect(collapsed).toContain('class="sr-only"')

    const preserved = renderToStaticMarkup(
      React.createElement(
        StatusMessage,
        { variant: "status", as: "p", preserveSpace: true, className: "min-h-[1.25rem]" },
        ""
      )
    )
    expect(preserved).toContain('role="status"')
    expect(preserved).toContain('class="min-h-[1.25rem]"')
  })
})

describe("Game component live region integration", () => {
  it("GameShell renders persistent polite and assertive status regions", () => {
    const loadingHtml = renderToStaticMarkup(
      React.createElement(
        LiveAnnouncerProvider,
        null,
        React.createElement(GameShell, {
          game: "kim",
          rules: ["Kural"],
          finished: false,
          loading: true,
          children: React.createElement("div", null, "Board"),
        })
      )
    )
    expect(loadingHtml).toContain('role="status"')
    expect(loadingHtml).toContain("Yükleniyor...")
    expect(loadingHtml).toContain('role="alert"')

    const errorHtml = renderToStaticMarkup(
      React.createElement(
        LiveAnnouncerProvider,
        null,
        React.createElement(GameShell, {
          game: "kim",
          rules: ["Kural"],
          finished: false,
          error: "Veri alınamadı",
          children: React.createElement("div", null, "Board"),
        })
      )
    )
    expect(errorHtml).toContain('role="alert"')
    expect(errorHtml).toContain("Veri alınamadı")
  })

  it("ResultPanel renders persistent status and alert regions", () => {
    const html = renderToStaticMarkup(
      React.createElement(
        LiveAnnouncerProvider,
        null,
        React.createElement(ResultPanel, {
          game: "kim",
          dateKey: "2026-12-11",
          score: 3,
          shareText: "Kim #1",
        })
      )
    )
    expect(html).toContain('role="status"')
    expect(html).toContain('role="alert"')
  })

  it("LeaderboardSubmit renders persistent status and alert regions", () => {
    const html = renderToStaticMarkup(
      React.createElement(
        LiveAnnouncerProvider,
        null,
        React.createElement(LeaderboardSubmit, {
          game: "ilk10",
          submissionKey: "q1_2026-12-11",
          gameDate: "2026-12-11",
          payload: {
            question_id: "q1",
            question_label: "Test",
            found: 10,
            lives_used: 1,
            is_complete: true,
          },
        })
      )
    )
    expect(html).toContain('role="status"')
    expect(html).toContain('role="alert"')
  })

  it("DialogContent wraps children in a scoped LiveAnnouncerProvider and Duello Countdown has no live region", () => {
    const root = path.join(__dirname, "..")
    const dialogSrc = fs.readFileSync(path.join(root, "components/ui/dialog.tsx"), "utf8")
    expect(dialogSrc).toContain("<LiveAnnouncerProvider>{children}</LiveAnnouncerProvider>")

    const layoutSrc = fs.readFileSync(path.join(root, "app/layout.tsx"), "utf8")
    expect(layoutSrc).toContain("<LiveAnnouncerProvider>{children}</LiveAnnouncerProvider>")

    const duelloSrc = fs.readFileSync(path.join(root, "components/games/duello-game.tsx"), "utf8")
    const countdownMatch = duelloSrc.match(/function Countdown\([\s\S]*?\n\}/)
    expect(countdownMatch).not.toBeNull()
    expect(countdownMatch![0]).not.toContain("aria-live")
    expect(countdownMatch![0]).not.toContain('role="status"')
    expect(countdownMatch![0]).not.toContain('role="alert"')
    expect(countdownMatch![0]).not.toContain("StatusMessage")
  })
})
