import { afterEach, describe, expect, it, vi } from "vitest"
import {
  DUELLO_LIST_POLL_MS,
  DUELLO_LIST_TTL_MS,
  DUELLO_LIST_URL,
  type DuelloList,
  type DuelloListing,
  type RoomListPollingTarget,
  duelloList,
  startRoomListPolling,
} from "@/lib/games/duello"

// Dynamic paths keep workers/ and functions/ out of root tsc --noEmit (which excludes them and has no @cloudflare/workers-types).
const WORKER_MODULE = "../workers/duello/index"
const FUNCTION_MODULE = "../functions/api/duello"

type MockDoc = RoomListPollingTarget & {
  setHidden: (hidden: boolean) => void
  listenerCount: () => number
}

function createMockDocument(initialHidden = false): MockDoc {
  let hidden = initialHidden
  const listeners = new Set<() => void>()
  return {
    get hidden() {
      return hidden
    },
    addEventListener(_type, listener) {
      listeners.add(listener)
    },
    removeEventListener(_type, listener) {
      listeners.delete(listener)
    },
    setHidden(next: boolean) {
      hidden = next
      for (const listener of [...listeners]) listener()
    },
    listenerCount() {
      return listeners.size
    },
  }
}

type MockStorage = {
  map: Map<string, unknown>
  putCount: number
  alarm: number | null
  get: <T>(keyOrKeys: string | string[]) => Promise<T | Map<string, T> | undefined>
  put: (keyOrEntries: string | Record<string, unknown>, value?: unknown) => Promise<void>
  delete: (key: string) => Promise<boolean>
  deleteAll: () => Promise<void>
  setAlarm: (time: number) => Promise<void>
  deleteAlarm: () => Promise<void>
}

function createMockStorage(initial?: Record<string, unknown>): MockStorage {
  const map = new Map<string, unknown>(Object.entries(initial ?? {}))
  const storage: MockStorage = {
    map,
    putCount: 0,
    alarm: null,
    async get<T>(keyOrKeys: string | string[]) {
      if (Array.isArray(keyOrKeys)) {
        const result = new Map<string, T>()
        for (const key of keyOrKeys) {
          if (map.has(key)) result.set(key, structuredClone(map.get(key)) as T)
        }
        return result
      }
      const value = map.get(keyOrKeys)
      return value === undefined ? undefined : (structuredClone(value) as T)
    },
    async put(keyOrEntries: string | Record<string, unknown>, value?: unknown) {
      storage.putCount += 1
      if (typeof keyOrEntries === "string") {
        map.set(keyOrEntries, structuredClone(value))
      } else {
        for (const [k, v] of Object.entries(keyOrEntries)) map.set(k, structuredClone(v))
      }
    },
    async delete(key: string) {
      return map.delete(key)
    },
    async deleteAll() {
      map.clear()
    },
    async setAlarm(time: number) {
      storage.alarm = time
    },
    async deleteAlarm() {
      storage.alarm = null
    },
  }
  return storage
}

type MockSocket = {
  readyState: number
  sent: string[]
  attachment: unknown
  send: (msg: string) => void
  close: () => void
  serializeAttachment: (value: unknown) => void
  deserializeAttachment: () => unknown
}

function createMockSocket(attachment: unknown): MockSocket {
  const socket: MockSocket = {
    readyState: 1,
    sent: [],
    attachment,
    send(msg: string) {
      socket.sent.push(msg)
    },
    close() {
      socket.readyState = 3
    },
    serializeAttachment(value: unknown) {
      socket.attachment = value
    },
    deserializeAttachment() {
      return socket.attachment
    },
  }
  return socket
}

function createMockCtx(storage: MockStorage, sockets: MockSocket[] = []) {
  const pending: Promise<unknown>[] = []
  return {
    storage,
    pending,
    blockConcurrencyWhile<T>(fn: () => Promise<T>) {
      const promise = fn()
      pending.push(promise)
      return promise
    },
    waitUntil(promise: Promise<unknown>) {
      pending.push(promise)
    },
    getWebSockets() {
      return sockets
    },
    acceptWebSocket(ws: MockSocket) {
      sockets.push(ws)
    },
    async flushPending() {
      while (pending.length > 0) {
        const batch = pending.splice(0, pending.length)
        await Promise.all(batch)
      }
    },
  }
}

function makeListing(
  code: string,
  overrides: Partial<Omit<DuelloListing, "at">> = {}
): Omit<DuelloListing, "at"> {
  return {
    code,
    mode: "superlig",
    live: false,
    names: ["Ali", null],
    score: [0, 0],
    watchers: 0,
    ...overrides,
  }
}

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("useRoomList / startRoomListPolling", () => {
  it("pauses polling when document.hidden is true and refreshes immediately on visibilitychange", async () => {
    vi.useFakeTimers()
    const doc = createMockDocument(false)
    const received: DuelloList[] = []
    const requestedUrls: string[] = []
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      requestedUrls.push(String(input))
      return Response.json({ open: [], live: [] } satisfies DuelloList)
    })

    const stop = startRoomListPolling((next) => received.push(next), {
      doc,
      fetchImpl: fetchMock as unknown as typeof fetch,
    })

    // Immediate fetch on mount when visible, without cache-busting &t= parameter
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(requestedUrls[0]).toBe(DUELLO_LIST_URL)
    expect(requestedUrls[0]).not.toContain("&t=")
    expect(received).toHaveLength(1)

    // Polls every 5 seconds while visible
    await vi.advanceTimersByTimeAsync(DUELLO_LIST_POLL_MS)
    expect(fetchMock).toHaveBeenCalledTimes(2)

    // Hiding the tab stops polling completely
    doc.setHidden(true)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(fetchMock).toHaveBeenCalledTimes(2)

    // Becoming visible triggers an immediate refresh and resumes 5s polling
    doc.setHidden(false)
    await vi.advanceTimersByTimeAsync(0)
    expect(fetchMock).toHaveBeenCalledTimes(3)

    await vi.advanceTimersByTimeAsync(DUELLO_LIST_POLL_MS)
    expect(fetchMock).toHaveBeenCalledTimes(4)

    stop()
    expect(doc.listenerCount()).toBe(0)
  })

  it("sends zero requests when mounted in an already-hidden tab", async () => {
    vi.useFakeTimers()
    const doc = createMockDocument(true)
    const fetchMock = vi.fn(async () => Response.json({ open: [], live: [] }))

    const stop = startRoomListPolling(() => {}, {
      doc,
      fetchImpl: fetchMock as unknown as typeof fetch,
    })

    await vi.advanceTimersByTimeAsync(60_000)
    expect(fetchMock).toHaveBeenCalledTimes(0)

    stop()
  })

  it("guards against overlapping slow fetches and aborts in-flight requests on hide or unmount", async () => {
    vi.useFakeTimers()
    const doc = createMockDocument(false)
    const signals: AbortSignal[] = []
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.signal) signals.push(init.signal)
      return new Promise<Response>(() => {})
    })

    const stop = startRoomListPolling(() => {}, {
      doc,
      fetchImpl: fetchMock as unknown as typeof fetch,
    })

    // First poll is in-flight; advancing multiple intervals must not start overlapping fetches
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(DUELLO_LIST_POLL_MS * 3)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(signals[0]?.aborted).toBe(false)

    // Hiding the tab aborts the in-flight request
    doc.setHidden(true)
    expect(signals[0]?.aborted).toBe(true)

    // Returning starts a new request; unmounting aborts it
    doc.setHidden(false)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(signals[1]?.aborted).toBe(false)

    stop()
    expect(signals[1]?.aborted).toBe(true)
  })
})

describe("functions/api/duello.ts edge caching", () => {
  it("caches liste=1 responses for 3 seconds with separate cache keys for avrupa=1 and legacy callers", async () => {
    const { onRequestGet } = await import(FUNCTION_MODULE)
    const cacheStore = new Map<string, Response>()
    const mockCache = {
      async match(req: Request) {
        const hit = cacheStore.get(req.url)
        return hit ? hit.clone() : undefined
      },
      async put(req: Request, res: Response) {
        cacheStore.set(req.url, res.clone())
      },
    }
    vi.stubGlobal("caches", { default: mockCache })

    const lobbyCalls: string[] = []
    const env = {
      DUELLO_LOBBY: {
        idFromName: (name: string) => name,
        get: () => ({
          fetch: async (url: string) => {
            lobbyCalls.push(url)
            const body = url.includes("avrupa=1")
              ? { open: [{ ...makeListing("AAAAAA", { mode: "avrupa" }), at: 1000 }], live: [] }
              : { open: [{ ...makeListing("BBBBBB", { mode: "superlig" }), at: 1000 }], live: [] }
            return Response.json(body)
          },
        }),
      },
    }

    const waitPromises: Promise<unknown>[] = []
    const waitUntil = (p: Promise<unknown>) => {
      waitPromises.push(p)
    }

    // First avrupa=1 request misses cache and populates it
    const r1 = await onRequestGet({
      env,
      request: new Request("https://ilk11.com/api/duello?liste=1&avrupa=1"),
      waitUntil,
    })
    await Promise.all(waitPromises)
    expect(r1.status).toBe(200)
    expect(r1.headers.get("Cache-Control")).toBe("public, max-age=3, s-maxage=3")
    expect(lobbyCalls).toEqual(["https://lobby/list?avrupa=1"])

    // Second avrupa=1 request (even with legacy &t= param) hits edge cache without calling DuelloLobby
    const r2 = await onRequestGet({
      env,
      request: new Request("https://ilk11.com/api/duello?liste=1&avrupa=1&t=999999"),
      waitUntil,
    })
    expect(r2.status).toBe(200)
    expect((await r2.json()).open[0].code).toBe("AAAAAA")
    expect(lobbyCalls).toHaveLength(1)

    // Legacy caller without avrupa=1 uses a separate cache key and fetches Süper Lig list
    const r3 = await onRequestGet({
      env,
      request: new Request("https://ilk11.com/api/duello?liste=1"),
      waitUntil,
    })
    await Promise.all(waitPromises)
    expect(r3.status).toBe(200)
    expect((await r3.json()).open[0].code).toBe("BBBBBB")
    expect(lobbyCalls).toEqual(["https://lobby/list?avrupa=1", "https://lobby/list"])

    // Second legacy request hits its own cache entry
    const r4 = await onRequestGet({
      env,
      request: new Request("https://ilk11.com/api/duello?liste=1"),
      waitUntil,
    })
    expect(r4.status).toBe(200)
    expect(lobbyCalls).toHaveLength(2)

    // Takım × Ülke caller (&avrupa=1&ulke=1) uses its own cache key and forwards ulke=1
    const r5 = await onRequestGet({
      env,
      request: new Request("https://ilk11.com/api/duello?liste=1&avrupa=1&ulke=1"),
      waitUntil,
    })
    await Promise.all(waitPromises)
    expect(r5.status).toBe(200)
    expect(lobbyCalls).toEqual(["https://lobby/list?avrupa=1", "https://lobby/list", "https://lobby/list?avrupa=1&ulke=1"])
  })
})

describe("DuelloRoom hibernation reported persistence", () => {
  it("persists reported listing to storage and skips duplicate POST /update after hibernation wake", async () => {
    const { DuelloRoom } = await import(WORKER_MODULE)
    const token = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
    const storage = createMockStorage({ code: "ABCDEF", origin: "https://ilk11.com" })
    const ws = createMockSocket({ token, modes: true })

    const lobbyUpdates: string[] = []
    const env = {
      LOBBY: {
        idFromName: (name: string) => name,
        get: () => ({
          fetch: async (_url: string, init?: RequestInit) => {
            lobbyUpdates.push(String(init?.body ?? ""))
            return new Response("ok", { status: 200 })
          },
        }),
      },
    }

    const ctx1 = createMockCtx(storage, [ws])
    const room1 = new DuelloRoom(ctx1, env)
    await ctx1.flushPending()

    // Player sits -> room reports open listing once and persists `reported` in storage
    await room1.webSocketMessage(ws, JSON.stringify({ t: "sit", name: "Ali" }))
    await ctx1.flushPending()
    expect(lobbyUpdates).toHaveLength(1)
    expect(storage.map.get("reported")).toBe(lobbyUpdates[0])

    // Simulate WebSocket hibernation wake: brand-new DuelloRoom instance sharing the same storage and open socket
    const ctx2 = createMockCtx(storage, [ws])
    const room2 = new DuelloRoom(ctx2, env)
    await ctx2.flushPending()

    // Re-sending `hello` triggers broadcast(), which computes the identical listing -> 0 duplicate POST /update calls
    await room2.webSocketMessage(ws, JSON.stringify({ t: "hello", token }))
    await ctx2.flushPending()
    expect(lobbyUpdates).toHaveLength(1)

    // Standing up changes the listing to null -> emits one new POST /update and persists it
    await room2.webSocketMessage(ws, JSON.stringify({ t: "stand" }))
    await ctx2.flushPending()
    expect(lobbyUpdates).toHaveLength(2)
    expect(JSON.parse(lobbyUpdates[1]).listing).toBeNull()
    expect(storage.map.get("reported")).toBe(lobbyUpdates[1])
  })
})

function updateRequest(code: string, listing: Omit<DuelloListing, "at"> | null) {
  return new Request("https://lobby/update", { method: "POST", body: JSON.stringify({ code, listing }) })
}

describe("DuelloLobby no-op filtering, coalesced writes, and response caching", () => {
  it("serves memory immediately but acknowledges updates and duplicates only after the batch is saved", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(10_000)

    const { DuelloLobby } = await import(WORKER_MODULE)
    const storage = createMockStorage()
    const ctx = createMockCtx(storage)
    const lobby = new DuelloLobby(ctx, {})
    await ctx.flushPending()

    await lobby.fetch(updateRequest("ZZZZZZ", null))
    expect(storage.putCount).toBe(0)

    const listingA = makeListing("AAAAAA")
    const acknowledged = vi.fn()
    const first = lobby.fetch(updateRequest("AAAAAA", listingA)).then(acknowledged)
    await vi.advanceTimersByTimeAsync(1000)
    const list = (await (await lobby.fetch(new Request("https://lobby/list?avrupa=1"))).json()) as DuelloList
    expect(list.open.map((r) => r.code)).toEqual(["AAAAAA"])

    const duplicate = lobby.fetch(updateRequest("AAAAAA", listingA)).then(acknowledged)
    const second = lobby.fetch(updateRequest("BBBBBB", makeListing("BBBBBB", { mode: "avrupa" }))).then(acknowledged)
    await vi.advanceTimersByTimeAsync(1999)
    expect(acknowledged).not.toHaveBeenCalled()
    expect(storage.putCount).toBe(0)

    await vi.advanceTimersByTimeAsync(1)
    await Promise.all([first, duplicate, second])
    expect(acknowledged).toHaveBeenCalledTimes(3)
    expect(storage.putCount).toBe(1)
    const persisted = storage.map.get("rooms") as DuelloListing[]
    expect(persisted.map((r) => r.code).sort()).toEqual(["AAAAAA", "BBBBBB"])

    await lobby.fetch(updateRequest("AAAAAA", listingA))
    expect(storage.putCount).toBe(1)
  })

  it("retains acknowledged additions and removals across an immediate restart", async () => {
    vi.useFakeTimers()
    const { DuelloLobby } = await import(WORKER_MODULE)
    const storage = createMockStorage({ rooms: [{ ...makeListing("AAAAAA"), at: Date.now() }] })
    const ctx = createMockCtx(storage)
    const lobby = new DuelloLobby(ctx, {})
    await ctx.flushPending()

    const updates = Promise.all([
      lobby.fetch(updateRequest("AAAAAA", null)),
      lobby.fetch(updateRequest("BBBBBB", makeListing("BBBBBB"))),
    ])
    await vi.advanceTimersByTimeAsync(3000)
    for (const response of await updates) expect(response.ok).toBe(true)

    const next = new DuelloLobby(ctx, {})
    await ctx.flushPending()
    const list = (await (await next.fetch(new Request("https://lobby/list"))).json()) as DuelloList
    expect(list.open.map((room) => room.code)).toEqual(["BBBBBB"])
  })

  it("retries an identical report when the previous batch failed to save", async () => {
    vi.useFakeTimers()
    const { DuelloLobby } = await import(WORKER_MODULE)
    const storage = createMockStorage()
    const ctx = createMockCtx(storage)
    const lobby = new DuelloLobby(ctx, {})
    await ctx.flushPending()
    vi.spyOn(storage, "put").mockRejectedValueOnce(new Error("write failed"))

    const report = () => lobby.fetch(updateRequest("AAAAAA", makeListing("AAAAAA")))
    const failed = expect(report()).rejects.toThrow("write failed")
    await vi.advanceTimersByTimeAsync(3000)
    await failed

    const retry = report()
    await vi.advanceTimersByTimeAsync(3000)
    expect((await retry).ok).toBe(true)
    expect(storage.map.get("rooms")).toEqual([expect.objectContaining({ code: "AAAAAA" })])
  })

  it("caches serialized GET /list JSON for avrupa and legacy callers and invalidates on update or TTL expiry", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(1_000)

    const { DuelloLobby } = await import(WORKER_MODULE)
    const storage = createMockStorage()
    const ctx = createMockCtx(storage)
    const lobby = new DuelloLobby(ctx, {})
    await ctx.flushPending()

    const updates = Promise.all([
      lobby.fetch(updateRequest("AAAAAA", makeListing("AAAAAA", { mode: "superlig" }))),
      lobby.fetch(updateRequest("BBBBBB", makeListing("BBBBBB", { mode: "avrupa" }))),
    ])
    await vi.advanceTimersByTimeAsync(3000)
    await updates

    const stringifySpy = vi.spyOn(JSON, "stringify")

    // First avrupa=1 call serializes once; second call hits cache
    const avrupa1 = (await (await lobby.fetch(new Request("https://lobby/list?avrupa=1"))).json()) as DuelloList
    expect(avrupa1.open.map((r) => r.code).sort()).toEqual(["AAAAAA", "BBBBBB"])
    expect(stringifySpy).toHaveBeenCalledTimes(1)

    const avrupa2 = (await (await lobby.fetch(new Request("https://lobby/list?avrupa=1"))).json()) as DuelloList
    expect(avrupa2.open.map((r) => r.code).sort()).toEqual(["AAAAAA", "BBBBBB"])
    expect(stringifySpy).toHaveBeenCalledTimes(1)

    // Legacy Süper Lig call uses its own cache slot (hiding Avrupa room)
    const legacy1 = (await (await lobby.fetch(new Request("https://lobby/list"))).json()) as DuelloList
    expect(legacy1.open.map((r) => r.code)).toEqual(["AAAAAA"])
    expect(stringifySpy).toHaveBeenCalledTimes(2)

    const legacy2 = (await (await lobby.fetch(new Request("https://lobby/list"))).json()) as DuelloList
    expect(legacy2.open.map((r) => r.code)).toEqual(["AAAAAA"])
    expect(stringifySpy).toHaveBeenCalledTimes(2)

    // Advancing past the 1-hour DUELLO_LIST_TTL_MS boundary invalidates the cache and drops expired rooms
    vi.setSystemTime(1_000 + DUELLO_LIST_TTL_MS)
    const expiredAvrupa = (await (await lobby.fetch(new Request("https://lobby/list?avrupa=1"))).json()) as DuelloList
    expect(expiredAvrupa).toEqual({ open: [], live: [] })
    expect(stringifySpy).toHaveBeenCalledTimes(3)

    const expiredLegacy = (await (await lobby.fetch(new Request("https://lobby/list"))).json()) as DuelloList
    expect(expiredLegacy).toEqual({ open: [], live: [] })
    expect(stringifySpy).toHaveBeenCalledTimes(4)
  })
})

describe("before-and-after benchmarks", () => {
  it("cuts background tab lobby polling from 12 req/min to 0 req/min", async () => {
    vi.useFakeTimers()

    // Baseline: unthrottled 5s interval polling while tab is hidden (60s window after hiding)
    let baselineRequests = 0
    const baselineInterval = setInterval(() => {
      baselineRequests += 1
    }, DUELLO_LIST_POLL_MS)
    await vi.advanceTimersByTimeAsync(60_000)
    clearInterval(baselineInterval)
    expect(baselineRequests).toBe(12)

    // Optimized: visibility-aware polling while tab is hidden (60s window after hiding)
    const doc = createMockDocument(false)
    let optimizedRequests = 0
    const fetchMock = vi.fn(async () => {
      optimizedRequests += 1
      return Response.json({ open: [], live: [] })
    })
    const stop = startRoomListPolling(() => {}, {
      doc,
      fetchImpl: fetchMock as unknown as typeof fetch,
    })
    await vi.advanceTimersByTimeAsync(0)
    doc.setHidden(true)
    const requestsBeforeHidden = optimizedRequests
    await vi.advanceTimersByTimeAsync(60_000)
    const backgroundRequests = optimizedRequests - requestsBeforeHidden
    stop()

    expect(backgroundRequests).toBe(0)
  })

  it("cuts DuelloLobby storage writes across a 20-update burst from 20 writes to 1 coalesced write", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(50_000)

    // Valid DUELLO_CODEs (6 chars from A-HJ-NP-Z2-9)
    const validCodes = Array.from({ length: 20 }, (_, i) => {
      const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
      return `AAAA${alphabet[i]}${alphabet[i + 1]}`
    })

    // Baseline simulation: immediate ctx.storage.put("rooms", ...) on every POST /update
    const baselineStorage = createMockStorage()
    const baselineRooms = new Map<string, DuelloListing>()
    for (const code of validCodes) {
      const now = Date.now()
      baselineRooms.set(code, { ...makeListing(code), at: now })
      const fresh = duelloList([...baselineRooms.values()], now)
      await baselineStorage.put("rooms", [...fresh.open, ...fresh.live])
    }
    expect(baselineStorage.putCount).toBe(20)

    // Optimized DuelloLobby: 20 concurrent POST /update calls share one write
    const { DuelloLobby } = await import(WORKER_MODULE)
    const optimizedStorage = createMockStorage()
    const ctx = createMockCtx(optimizedStorage)
    const lobby = new DuelloLobby(ctx, {})
    await ctx.flushPending()

    const burst = Promise.all(validCodes.map((code) => lobby.fetch(updateRequest(code, makeListing(code)))))
    await vi.advanceTimersByTimeAsync(2999)
    expect(optimizedStorage.putCount).toBe(0)
    await vi.advanceTimersByTimeAsync(1)
    await burst
    expect(optimizedStorage.putCount).toBe(1)
    expect((optimizedStorage.map.get("rooms") as DuelloListing[]).length).toBe(20)
  })
})
