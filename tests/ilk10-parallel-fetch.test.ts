import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { Ilk10DailyPayload, Ilk10EntityTypeSchedule, TrimmedAutocompleteEntry } from "@/lib/ilk10-autocomplete"
import type { Ilk10Question } from "@/types/ilk10"

;(globalThis as typeof globalThis & { React: typeof React }).React = React

const pendingEffects: Array<() => void | (() => void)> = []

vi.mock("react", async () => {
  const actual = await vi.importActual<typeof import("react")>("react")
  return {
    ...actual,
    default: actual,
    useEffect: (effect: () => void | (() => void)) => {
      pendingEffects.push(effect)
    },
  }
})

vi.mock("next/link", () => ({
  default: ({ children, href, ...props }: { children?: React.ReactNode; href: string }) =>
    React.createElement("a", { href, ...props }, children),
}))

vi.mock("@/components/live-announcer", () => ({
  useAnnounce: () => () => {},
}))

vi.mock("@/components/leaderboard-modal", () => ({
  LeaderboardModal: () => null,
}))

vi.mock("@/components/leaderboard-submit", () => ({
  LeaderboardSubmit: () => null,
}))

function flushEffects() {
  const effects = pendingEffects.splice(0, pendingEffects.length)
  for (const effect of effects) effect()
}

async function flushMicrotasks() {
  await Promise.resolve()
  await Promise.resolve()
  await new Promise((resolve) => setTimeout(resolve, 0))
}

function jsonResponse(body: unknown, ok = true, status = 200): Response {
  return {
    ok,
    status,
    json: async () => body,
  } as Response
}

function makeQuestion(entityType: "player" | "coach", id: string): Ilk10Question {
  return {
    id,
    prompt: "Test prompt",
    shortLabel: "Test",
    entityType,
    category: "all-time",
    sourceLabel: "Test",
    answers: Array.from({ length: 10 }, (_, idx) => ({
      value: `Secret Answer ${idx + 1}`,
      scoreLabel: `${10 - idx}`,
    })),
  }
}

describe("ilk10 parallel daily and autocomplete fetching", () => {
  const originalFetch = globalThis.fetch

  beforeEach(() => {
    vi.resetModules()
    pendingEffects.length = 0
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
    vi.restoreAllMocks()
  })

  it("initiates daily JSON, player autocomplete, and entity-types fetches in parallel on mount while keeping answers hidden", async () => {
    let resolveDaily!: (res: Response) => void
    let resolveAutocomplete!: (res: Response) => void
    let resolveSchedule!: (res: Response) => void

    const fetchMock = vi.fn<(input: RequestInfo | URL) => Promise<Response>>((input) => {
      const url = String(input)
      if (url.startsWith("/data/ilk10/daily/")) {
        return new Promise<Response>((resolve) => {
          resolveDaily = resolve
        })
      }
      if (url.startsWith("/data/ilk10/autocomplete/player.json")) {
        return new Promise<Response>((resolve) => {
          resolveAutocomplete = resolve
        })
      }
      if (url.startsWith("/data/ilk10/entity-types.json")) {
        return new Promise<Response>((resolve) => {
          resolveSchedule = resolve
        })
      }
      throw new Error(`Unexpected fetch: ${url}`)
    })
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const { Ilk10GamePage } = await import("@/components/ilk10-game-page")
    const html = renderToStaticMarkup(
      React.createElement(Ilk10GamePage, {
        adminMode: true,
        forcedDateKey: "2026-04-16",
      })
    )

    // Answers must never appear in markup before daily & autocomplete resolve
    expect(html).not.toContain("Secret Answer 1")
    expect(html).toContain("Günün sorusu yükleniyor...")

    flushEffects()

    // All three fetches start in the same initial turn before daily JSON resolves
    const urls = fetchMock.mock.calls.map((call) => String(call[0]))
    expect(urls.some((url) => url.startsWith("/data/ilk10/daily/2026-04-16.json?"))).toBe(true)
    expect(urls.some((url) => url.startsWith("/data/ilk10/autocomplete/player.json?"))).toBe(true)
    expect(urls.some((url) => url.startsWith("/data/ilk10/entity-types.json?"))).toBe(true)

    const payload: Ilk10DailyPayload = {
      dateKey: "2026-04-16",
      dayIndex: 100,
      question: makeQuestion("player", "q-player"),
    }
    const schedule: Ilk10EntityTypeSchedule = {
      defaultEntityType: "player",
      firstDateKey: "2026-02-01",
      lastDateKey: "2027-12-31",
      byDate: { "2026-04-12": "coach" },
    }
    const entries: TrimmedAutocompleteEntry[] = [{ id: "player:1", label: "Hakan Sukur" }]

    resolveDaily(jsonResponse(payload))
    resolveSchedule(jsonResponse(schedule))
    resolveAutocomplete(jsonResponse(entries))
    await flushMicrotasks()
  })

  it("uses cached entity-types schedule to preload the exact non-player entity in parallel when switching dates in admin mode", async () => {
    const schedule: Ilk10EntityTypeSchedule = {
      defaultEntityType: "player",
      firstDateKey: "2026-02-01",
      lastDateKey: "2027-12-31",
      byDate: { "2026-04-12": "coach" },
    }
    const fetchMock = vi.fn<(input: RequestInfo | URL) => Promise<Response>>((input) => {
      const url = String(input)
      if (url.startsWith("/data/ilk10/entity-types.json")) {
        return Promise.resolve(jsonResponse(schedule))
      }
      if (url.startsWith("/data/ilk10/autocomplete/player.json")) {
        return Promise.resolve(jsonResponse([{ id: "player:1", label: "Hakan Sukur" }]))
      }
      if (url.startsWith("/data/ilk10/autocomplete/coach.json")) {
        return Promise.resolve(jsonResponse([{ id: "coach:1", label: "Fatih Terim" }]))
      }
      if (url.startsWith("/data/ilk10/daily/2026-04-16.json")) {
        return Promise.resolve(
          jsonResponse({
            dateKey: "2026-04-16",
            dayIndex: 100,
            question: makeQuestion("player", "q-player"),
          })
        )
      }
      if (url.startsWith("/data/ilk10/daily/2026-04-12.json")) {
        return new Promise<Response>(() => {})
      }
      throw new Error(`Unexpected fetch: ${url}`)
    })
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const { Ilk10GamePage } = await import("@/components/ilk10-game-page")

    // Initial render warms entityTypesCache
    renderToStaticMarkup(
      React.createElement(Ilk10GamePage, {
        adminMode: true,
        forcedDateKey: "2026-04-16",
      })
    )
    flushEffects()
    await flushMicrotasks()

    fetchMock.mockClear()

    // Switching to a coach date immediately fetches daily + coach autocomplete in parallel
    renderToStaticMarkup(
      React.createElement(Ilk10GamePage, {
        adminMode: true,
        forcedDateKey: "2026-04-12",
      })
    )
    flushEffects()

    const urls = fetchMock.mock.calls.map((call) => String(call[0]))
    expect(urls.some((url) => url.startsWith("/data/ilk10/daily/2026-04-12.json?"))).toBe(true)
    expect(urls.some((url) => url.startsWith("/data/ilk10/autocomplete/coach.json?"))).toBe(true)
    expect(urls.some((url) => url.startsWith("/data/ilk10/autocomplete/player.json?"))).toBe(false)
    expect(urls.some((url) => url.startsWith("/data/ilk10/entity-types.json?"))).toBe(false)
  })

  it("swallows speculative preload rejections without unhandled promise rejections", async () => {
    const unhandled: unknown[] = []
    const onUnhandled = (reason: unknown) => unhandled.push(reason)
    process.on("unhandledRejection", onUnhandled)

    try {
      const fetchMock = vi.fn<(input: RequestInfo | URL) => Promise<Response>>((input) => {
        const url = String(input)
        if (url.startsWith("/data/ilk10/autocomplete/")) {
          return Promise.reject(new Error("network down"))
        }
        if (url.startsWith("/data/ilk10/entity-types.json")) {
          return Promise.resolve(jsonResponse(null, false, 404))
        }
        return Promise.resolve(
          jsonResponse({
            dateKey: "2026-04-16",
            dayIndex: 100,
            question: makeQuestion("player", "q-player"),
          })
        )
      })
      globalThis.fetch = fetchMock as unknown as typeof fetch

      const { Ilk10GamePage } = await import("@/components/ilk10-game-page")
      renderToStaticMarkup(
        React.createElement(Ilk10GamePage, {
          adminMode: true,
          forcedDateKey: "2026-04-16",
        })
      )
      flushEffects()
      await flushMicrotasks()

      expect(unhandled).toEqual([])
    } finally {
      process.off("unhandledRejection", onUnhandled)
    }
  })
})
