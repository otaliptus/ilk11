import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { NewGameKey, PlayerIndexRow, RankedPlayerRow } from "@/lib/games/types"

;(globalThis as typeof globalThis & { React: typeof React }).React = React

const pendingEffects: Array<() => void | (() => void)> = []
const searchParamsState = { query: "" }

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

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(searchParamsState.query),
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

function jsonResponse(rows: (PlayerIndexRow | RankedPlayerRow)[], ok = true, status = 200): Response {
  return {
    ok,
    status,
    json: async () => rows,
  } as Response
}

describe("search index prefetch", () => {
  const originalFetch = globalThis.fetch
  const originalWebSocket = globalThis.WebSocket
  const originalLocation = globalThis.location
  const originalLocalStorage = globalThis.localStorage
  const originalSessionStorage = globalThis.sessionStorage

  beforeEach(() => {
    vi.resetModules()
    pendingEffects.length = 0
    searchParamsState.query = ""
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
    globalThis.WebSocket = originalWebSocket
    Object.defineProperty(globalThis, "location", { value: originalLocation, configurable: true, writable: true })
    Object.defineProperty(globalThis, "localStorage", { value: originalLocalStorage, configurable: true, writable: true })
    Object.defineProperty(globalThis, "sessionStorage", { value: originalSessionStorage, configurable: true, writable: true })
    vi.restoreAllMocks()
  })

  it("declares searchSource metadata for all search-based games", async () => {
    const { NEW_GAMES } = await import("@/lib/games/meta")
    const expected: Record<NewGameKey, string | undefined> = {
      kesisim: "duello-players",
      kariyer: "players",
      kopru: "duello-players",
      hedef: "players",
      kim: "players",
      alfabe: "duello-players",
      hoca: "teams",
      hangisi: undefined,
      fazlalik: undefined,
      kac: undefined,
      bulmaca: undefined,
    }
    for (const [game, source] of Object.entries(expected)) {
      expect(NEW_GAMES[game as NewGameKey].searchSource).toBe(source)
    }
    expect(NEW_GAMES.hedef.off).toBe(true)
  })

  it("skips fetch for null and deduplicates concurrent preloadPlayerIndex and usePlayerIndex calls", async () => {
    let resolveFetch!: (res: Response) => void
    const fetchMock = vi.fn<(input: RequestInfo | URL) => Promise<Response>>(
      () => new Promise<Response>((resolve) => { resolveFetch = resolve })
    )
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const { preloadPlayerIndex, usePlayerIndex } = await import("@/lib/games/client")

    preloadPlayerIndex(null)
    expect(fetchMock).not.toHaveBeenCalled()

    preloadPlayerIndex("players")
    preloadPlayerIndex("players")
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(/^\/data\/games\/players\.json\?v=/)

    function Consumer() {
      usePlayerIndex("players")
      return null
    }
    renderToStaticMarkup(React.createElement(Consumer))
    flushEffects()

    expect(fetchMock).toHaveBeenCalledTimes(1)

    resolveFetch(jsonResponse([[1, "Hakan Şükür", "1992-2008"]]))
    await flushMicrotasks()

    preloadPlayerIndex("players")
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("swallows preload rejections, evicts failed cache entries, and retries cleanly on usePlayerIndex mount", async () => {
    const unhandled: unknown[] = []
    const onUnhandled = (reason: unknown) => unhandled.push(reason)
    process.on("unhandledRejection", onUnhandled)

    try {
      const fetchMock = vi
        .fn()
        .mockRejectedValueOnce(new Error("network down"))
        .mockResolvedValueOnce(jsonResponse([], false, 503))
        .mockResolvedValueOnce(jsonResponse([[7, "Alex de Souza", "2004-2012"]]))
      globalThis.fetch = fetchMock as unknown as typeof fetch

      const { preloadPlayerIndex, usePlayerIndex } = await import("@/lib/games/client")

      // First failure: network rejection
      preloadPlayerIndex("players")
      await flushMicrotasks()
      expect(unhandled).toEqual([])
      expect(fetchMock).toHaveBeenCalledTimes(1)

      // Second failure: non-OK HTTP status
      preloadPlayerIndex("players")
      await flushMicrotasks()
      expect(unhandled).toEqual([])
      expect(fetchMock).toHaveBeenCalledTimes(2)

      // Subsequent PlayerSearch / usePlayerIndex mount retries cleanly
      function Consumer() {
        usePlayerIndex("players")
        return null
      }
      renderToStaticMarkup(React.createElement(Consumer))
      flushEffects()
      await flushMicrotasks()

      expect(fetchMock).toHaveBeenCalledTimes(3)
      expect(unhandled).toEqual([])
    } finally {
      process.off("unhandledRejection", onUnhandled)
    }
  })

  it("prefetches declared search indexes on GameShell mount while loading, and skips closed or non-search games", async () => {
    const fetchMock = vi.fn<(input: RequestInfo | URL) => Promise<Response>>(() => Promise.resolve(jsonResponse([])))
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const { GameShell } = await import("@/components/games/game-shell")
    const { NEW_GAMES } = await import("@/lib/games/meta")

    const activeSearchGames: Array<[NewGameKey, string]> = [
      ["alfabe", "duello-players"],
      ["kim", "players"],
      ["kopru", "duello-players"],
      ["kariyer", "players"],
      ["kesisim", "duello-players"],
      ["hoca", "teams"],
    ]

    for (const [game, source] of activeSearchGames) {
      vi.resetModules()
      pendingEffects.length = 0
      fetchMock.mockClear()
      const { GameShell: FreshGameShell } = await import("@/components/games/game-shell")

      renderToStaticMarkup(
        React.createElement(FreshGameShell, {
          game,
          rules: [],
          finished: false,
          loading: true,
          children: React.createElement("div"),
        })
      )
      flushEffects()

      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(new RegExp(`^/data/games/${source}\\.json\\?v=`))
    }

    // Closed game (hedef) skips prefetch while off is true
    fetchMock.mockClear()
    renderToStaticMarkup(
      React.createElement(GameShell, {
        game: "hedef",
        rules: [],
        finished: false,
        loading: true,
        children: React.createElement("div"),
      })
    )
    flushEffects()
    expect(fetchMock).not.toHaveBeenCalled()

    // Non-search game skips prefetch
    fetchMock.mockClear()
    renderToStaticMarkup(
      React.createElement(GameShell, {
        game: "hangisi",
        rules: [],
        finished: false,
        loading: true,
        children: React.createElement("div"),
      })
    )
    flushEffects()
    expect(fetchMock).not.toHaveBeenCalled()

    // Re-enabling hedef prefetches players automatically
    vi.resetModules()
    pendingEffects.length = 0
    fetchMock.mockClear()
    const { NEW_GAMES: FreshGames } = await import("@/lib/games/meta")
    const { GameShell: ReenabledShell } = await import("@/components/games/game-shell")
    const previousOff = FreshGames.hedef.off
    FreshGames.hedef.off = false
    try {
      renderToStaticMarkup(
        React.createElement(ReenabledShell, {
          game: "hedef",
          rules: [],
          finished: false,
          loading: true,
          children: React.createElement("div"),
        })
      )
      flushEffects()
      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(/^\/data\/games\/players\.json\?v=/)
    } finally {
      FreshGames.hedef.off = previousOff
      NEW_GAMES.hedef.off = previousOff
    }
  })

  it("prefetches Duello player and team indexes on Room mount before WebSocket state arrives", async () => {
    const fetchMock = vi.fn<(input: RequestInfo | URL) => Promise<Response>>(() => Promise.resolve(jsonResponse([])))
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const wsUrls: string[] = []
    class FakeWebSocket {
      static OPEN = 1
      readyState = 0
      onopen: (() => void) | null = null
      onmessage: ((event: MessageEvent) => void) | null = null
      onclose: (() => void) | null = null
      constructor(url: string) {
        wsUrls.push(url)
      }
      send() {}
      close() {}
    }
    globalThis.WebSocket = FakeWebSocket as unknown as typeof WebSocket

    const storage = new Map<string, string>()
    const fakeStorage = {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => { storage.set(key, value) },
      removeItem: (key: string) => { storage.delete(key) },
    }
    Object.defineProperty(globalThis, "location", {
      value: { protocol: "https:", host: "play.otaliptus.com", origin: "https://play.otaliptus.com" },
      configurable: true,
      writable: true,
    })
    Object.defineProperty(globalThis, "localStorage", { value: fakeStorage, configurable: true, writable: true })
    Object.defineProperty(globalThis, "sessionStorage", { value: fakeStorage, configurable: true, writable: true })

    // Süper Lig room (?oda=ABCDEF)
    searchParamsState.query = "oda=ABCDEF"
    const { DuelloGame: SuperLigDuello } = await import("@/components/games/duello-game")
    renderToStaticMarkup(React.createElement(SuperLigDuello))
    flushEffects()

    expect(wsUrls).toEqual(["wss://play.otaliptus.com/api/duello?oda=ABCDEF&mod=superlig&ulke=1"])
    const superligUrls = fetchMock.mock.calls.map((call) => String(call[0]))
    expect(superligUrls).toHaveLength(2)
    expect(superligUrls.some((url) => url.startsWith("/data/games/duello-players.json?"))).toBe(true)
    expect(superligUrls.some((url) => url.startsWith("/data/games/teams.json?"))).toBe(true)

    // Avrupa room (?oda=ABCDEF&mod=avrupa): preloads teams only; zero player shards fetched on room entry.
    vi.resetModules()
    pendingEffects.length = 0
    fetchMock.mockClear()
    wsUrls.length = 0
    searchParamsState.query = "oda=ABCDEF&mod=avrupa"
    const { DuelloGame: AvrupaDuello } = await import("@/components/games/duello-game")
    renderToStaticMarkup(React.createElement(AvrupaDuello))
    flushEffects()

    expect(wsUrls).toEqual(["wss://play.otaliptus.com/api/duello?oda=ABCDEF&mod=avrupa&ulke=1"])
    const avrupaUrls = fetchMock.mock.calls.map((call) => String(call[0]))
    expect(avrupaUrls).toHaveLength(1)
    expect(avrupaUrls[0]).toMatch(/^\/data\/games\/avrupa-teams\.json\?v=/)
    expect(avrupaUrls.some((url) => url.includes("avrupa-players"))).toBe(false)

    vi.resetModules()
    pendingEffects.length = 0
    fetchMock.mockClear()
    wsUrls.length = 0
    searchParamsState.query = "oda=ABCDEF&mod=ulke"
    const { DuelloGame: UlkeDuello } = await import("@/components/games/duello-game")
    renderToStaticMarkup(React.createElement(UlkeDuello))
    flushEffects()
    expect(wsUrls).toEqual(["wss://play.otaliptus.com/api/duello?oda=ABCDEF&mod=ulke&ulke=1"])
    expect(fetchMock.mock.calls.map(([url]) => String(url).split("?")[0]).sort()).toEqual([
      "/data/games/duello-players.json", "/data/games/nations.json", "/data/games/teams.json",
    ])
  })

  it("keeps the built player ranking rather than sorting it again by display name", async () => {
    globalThis.fetch = vi.fn(async () => jsonResponse([
      [1, "Gökhan Süzen"], [2, "Gökhan Sakar"], [3, "Gökhan Sazdağı"],
    ])) as unknown as typeof fetch
    const { loadIndex, searchPlayers } = await import("@/lib/games/client")
    const pool = await loadIndex("players")
    expect(searchPlayers(pool, "gokhan s").map((player) => player.id)).toEqual([1, 2, 3])
  })

  it("lazily fetches and deduplicates Avrupa player shards with cache eviction on error", async () => {
    let resolveShard!: (res: Response) => void
    const fetchMock = vi
      .fn<(input: RequestInfo | URL) => Promise<Response>>()
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { resolveShard = resolve }))
      .mockRejectedValueOnce(new Error("network down"))
      .mockResolvedValueOnce(jsonResponse([[10, "Hakan Şükür", 88]]))
    globalThis.fetch = fetchMock as unknown as typeof fetch

    const { loadPlayerShard, playerShardKey, preloadPlayerIndex } = await import("@/lib/games/client")

    // Preloading a sharded source is a no-op.
    preloadPlayerIndex("avrupa-players")
    expect(fetchMock).not.toHaveBeenCalled()

    // Turkish folding maps Ş -> s, İ -> i, non-alpha -> null.
    expect(playerShardKey("Şükür")).toBe("s")
    expect(playerShardKey("İcardi")).toBe("i")
    expect(playerShardKey("123")).toBeNull()
    expect(playerShardKey("")).toBeNull()

    // Concurrent calls for the same shard share one in-flight request.
    const p1 = loadPlayerShard("avrupa-players", "m")
    const p2 = loadPlayerShard("avrupa-players", "m")
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(/^\/data\/games\/avrupa-players\/ranked\/m\.json\?v=/)

    resolveShard(jsonResponse([[1, "Mauro Icardi", 75]]))
    const [r1, r2] = await Promise.all([p1, p2])
    expect(r1).toHaveLength(1)
    expect(r1[0]).toMatchObject({ id: 1, name: "Mauro Icardi", hint: "", order: 75 })
    expect(r2).toBe(r1)

    // Cached shard serves from memory with zero additional fetches.
    const r3 = await loadPlayerShard("avrupa-players", "m")
    expect(r3).toBe(r1)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // Failed shard fetch is evicted and retries cleanly.
    await expect(loadPlayerShard("avrupa-players", "h")).rejects.toThrow("network down")
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const retried = await loadPlayerShard("avrupa-players", "h")
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(retried[0]).toMatchObject({ id: 10, name: "Hakan Şükür", hint: "" })
  })
})
