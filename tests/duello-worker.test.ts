import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  DUELLO_PICK_SECONDS,
  type DuelloData,
  type DuelloRoom as RoomState,
  type DuelloServerMessage,
  type DuelloUlkeData,
  duelloPick,
  duelloReady,
  duelloRoom,
  duelloShared,
  duelloSit,
} from "@/lib/games/duello"

const TOKEN_A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
const TOKEN_B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"

const SAMPLE_DATA: DuelloData = {
  clubs: {
    1: [[10, 50], [12, 30]],
    2: [[10, 20], [12, 100]],
    3: [[14, 10]],
  },
}

type Deferred<T> = {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason?: unknown) => void
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

class MockWebSocket {
  readyState = 1
  attachment: unknown = null
  sent: DuelloServerMessage[] = []
  closed = false

  send(data: string) {
    this.sent.push(JSON.parse(data) as DuelloServerMessage)
  }

  close() {
    this.closed = true
    this.readyState = 3
  }

  serializeAttachment(value: unknown) {
    this.attachment = value
  }

  deserializeAttachment() {
    return this.attachment
  }
}

class MockStorage {
  private store = new Map<string, unknown>()
  alarm: number | null = null
  getCalls: Array<string | string[]> = []
  putCalls: Array<Record<string, unknown>> = []
  alarmCalls: Array<{ type: "set" | "delete"; value?: number }> = []
  inFlight = 0
  maxConcurrent = 0
  putAndAlarmOverlapped = false
  private putInFlight = 0
  private alarmInFlight = 0
  private delayOps = false

  constructor(initial?: Record<string, unknown>) {
    if (initial) {
      for (const [k, v] of Object.entries(initial)) this.store.set(k, structuredClone(v))
    }
  }

  setDelayOps(enabled: boolean) {
    this.delayOps = enabled
  }

  resetStats() {
    this.getCalls = []
    this.putCalls = []
    this.alarmCalls = []
    this.inFlight = 0
    this.maxConcurrent = 0
    this.putAndAlarmOverlapped = false
    this.putInFlight = 0
    this.alarmInFlight = 0
  }

  peek<T>(key: string): T | undefined {
    return this.store.get(key) as T | undefined
  }

  private async track<T>(kind: "get" | "put" | "alarm", fn: () => T): Promise<T> {
    this.inFlight += 1
    if (this.inFlight > this.maxConcurrent) this.maxConcurrent = this.inFlight
    if (kind === "put") this.putInFlight += 1
    if (kind === "alarm") this.alarmInFlight += 1
    if (this.putInFlight > 0 && this.alarmInFlight > 0) this.putAndAlarmOverlapped = true
    try {
      if (this.delayOps) {
        await new Promise((r) => setTimeout(r, 10))
      } else {
        await Promise.resolve()
      }
      return fn()
    } finally {
      if (kind === "put") this.putInFlight -= 1
      if (kind === "alarm") this.alarmInFlight -= 1
      this.inFlight -= 1
    }
  }

  async get<T = unknown>(keyOrKeys: string | string[]): Promise<T | Map<string, T> | undefined> {
    this.getCalls.push(Array.isArray(keyOrKeys) ? [...keyOrKeys] : keyOrKeys)
    return this.track("get", () => {
      if (Array.isArray(keyOrKeys)) {
        const result = new Map<string, T>()
        for (const key of keyOrKeys) {
          if (this.store.has(key)) result.set(key, structuredClone(this.store.get(key)) as T)
        }
        return result
      }
      return this.store.has(keyOrKeys) ? (structuredClone(this.store.get(keyOrKeys)) as T) : undefined
    })
  }

  async put(keyOrEntries: string | Record<string, unknown>, value?: unknown): Promise<void> {
    const entries = typeof keyOrEntries === "string" ? { [keyOrEntries]: value } : keyOrEntries
    this.putCalls.push(structuredClone(entries))
    await this.track("put", () => {
      for (const [k, v] of Object.entries(entries)) {
        this.store.set(k, structuredClone(v))
      }
    })
  }

  async setAlarm(time: number): Promise<void> {
    this.alarmCalls.push({ type: "set", value: time })
    await this.track("alarm", () => {
      this.alarm = time
    })
  }

  async deleteAlarm(): Promise<void> {
    this.alarmCalls.push({ type: "delete" })
    await this.track("alarm", () => {
      this.alarm = null
    })
  }

  async deleteAll(): Promise<void> {
    await this.track("put", () => {
      this.store.clear()
      this.alarm = null
    })
  }
}

class MockDurableObjectState {
  storage: MockStorage
  private sockets: MockWebSocket[] = []
  waitUntilPromises: Promise<unknown>[] = []
  ready: Promise<void> = Promise.resolve()

  constructor(storage: MockStorage) {
    this.storage = storage
  }

  blockConcurrencyWhile<T>(fn: () => Promise<T>): Promise<T> {
    const p = fn()
    this.ready = p.then(() => undefined)
    return p
  }

  acceptWebSocket(ws: MockWebSocket) {
    this.sockets.push(ws)
  }

  getWebSockets(): MockWebSocket[] {
    return this.sockets
  }

  waitUntil(promise: Promise<unknown>) {
    this.waitUntilPromises.push(promise)
  }
}

interface DuelloRoomInstance {
  fetch(request: Request): Promise<Response & { webSocket?: MockWebSocket }>
  webSocketMessage(ws: MockWebSocket, raw: string | ArrayBuffer): Promise<void>
  webSocketClose(ws: MockWebSocket): Promise<void>
  alarm(): Promise<void>
}

interface DuelloRoomConstructor {
  new (ctx: MockDurableObjectState, env: { LOBBY: unknown }): DuelloRoomInstance
}

let DuelloRoomCtor: DuelloRoomConstructor

async function loadWorkerClass(): Promise<DuelloRoomConstructor> {
  if (!DuelloRoomCtor) {
    const workerModulePath = "../workers/duello/index"
    const mod = (await import(workerModulePath)) as { DuelloRoom: DuelloRoomConstructor }
    DuelloRoomCtor = mod.DuelloRoom
  }
  return DuelloRoomCtor
}

function makeLobbyEnv() {
  return {
    LOBBY: {
      idFromName: () => "lobby-id",
      get: () => ({
        fetch: () => Promise.resolve(new Response("ok")),
      }),
    },
  }
}

function wsUpgradeRequest(url: string): Request {
  return new Request(url, { headers: { Upgrade: "websocket" } })
}

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  })
}

const OriginalResponse = globalThis.Response

let createdPairs: Array<[MockWebSocket, MockWebSocket]> = []

beforeEach(async () => {
  createdPairs = []
  await loadWorkerClass()

  class MockWebSocketPair {
    0: MockWebSocket
    1: MockWebSocket
    constructor() {
      const client = new MockWebSocket()
      const server = new MockWebSocket()
      this[0] = client
      this[1] = server
      createdPairs.push([client, server])
    }
  }

  vi.stubGlobal("WebSocketPair", MockWebSocketPair)

  const ResponseProxy = new Proxy(OriginalResponse, {
    construct(target, args: [BodyInit | null | undefined, (ResponseInit & { webSocket?: MockWebSocket })?]) {
      const [body, init] = args
      if (init?.status === 101) {
        return {
          status: 101,
          ok: false,
          webSocket: init.webSocket,
          headers: new Headers(),
        } as unknown as Response
      }
      return new target(body, init)
    },
  })
  vi.stubGlobal("Response", ResponseProxy)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function connectPlayer(
  room: DuelloRoomInstance,
  origin: string,
  code: string,
  token: string,
  mod?: string
): Promise<MockWebSocket> {
  const query = mod ? `oda=${code}&mod=${mod}` : `oda=${code}`
  const res = await room.fetch(wsUpgradeRequest(`${origin}/api/duello?${query}`))
  expect(res.status).toBe(101)
  const serverWs = createdPairs[createdPairs.length - 1][1]
  await room.webSocketMessage(serverWs, JSON.stringify({ t: "hello", token }))
  return serverWs
}

describe("DuelloRoom worker optimizations and concurrency", () => {
  it("batches cold-start storage reads into a single ctx.storage.get call", async () => {
    const savedRoom = duelloRoom()
    savedRoom.mode = "avrupa"
    const storage = new MockStorage({
      room: savedRoom,
      origin: "https://cold-start.example",
      code: "ABCDEF",
      reported: JSON.stringify({ code: "ABCDEF", listing: null }),
    })
    const ctx = new MockDurableObjectState(storage)
    const room = new DuelloRoomCtor(ctx, makeLobbyEnv())
    await ctx.ready

    expect(storage.getCalls).toHaveLength(1)
    expect(storage.getCalls[0]).toEqual(["room", "origin", "code", "reported"])

    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(jsonResponse(SAMPLE_DATA))))
    storage.resetStats()
    await room.fetch(wsUpgradeRequest("https://cold-start.example/api/duello?oda=ABCDEF&mod=avrupa"))
    await Promise.all(ctx.waitUntilPromises)

    // Since room, origin, code, and reported were restored from the batched read, no dirty keys need to be written.
    expect(storage.putCalls).toHaveLength(0)
  })

  it("coalesces fetch writes into one storage.put, runs in parallel with schedule, and waits for players before loading rosters", async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal("fetch", fetchSpy)

    const storage = new MockStorage()
    storage.setDelayOps(true)
    const ctx = new MockDurableObjectState(storage)
    const room = new DuelloRoomCtor(ctx, makeLobbyEnv())
    await ctx.ready
    storage.resetStats()

    const origin = "https://upgrade-batch.example"
    const res = await room.fetch(wsUpgradeRequest(`${origin}/api/duello?oda=ABCDEF&mod=superlig`))

    // A spectator can see the lobby without loading any roster.
    expect(res.status).toBe(101)
    const statePuts = storage.putCalls.filter((call) => !("reported" in call))
    expect(statePuts).toHaveLength(1)
    expect(statePuts[0]).toMatchObject({
      origin,
      code: "ABCDEF",
      room: expect.objectContaining({ mode: "superlig" }),
    })
    expect(storage.putAndAlarmOverlapped).toBe(true)
    expect(storage.maxConcurrent).toBeGreaterThanOrEqual(2)

    expect(fetchSpy).not.toHaveBeenCalled()
    await Promise.all(ctx.waitUntilPromises)

    // Second visitor joining the initialized room writes 0 storage keys.
    storage.resetStats()
    const res2 = await room.fetch(wsUpgradeRequest(`${origin}/api/duello?oda=ABCDEF&mod=superlig`))
    expect(res2.status).toBe(101)
    expect(storage.putCalls).toHaveLength(0)
  })

  it("does not repeat room writes or broadcasts when the current state is confirmed again", async () => {
    const storage = new MockStorage()
    const ctx = new MockDurableObjectState(storage)
    const room = new DuelloRoomCtor(ctx, makeLobbyEnv())
    await ctx.ready
    const ws = await connectPlayer(room, "https://lobby.example", "ABCDEF", TOKEN_A)
    await room.webSocketMessage(ws, JSON.stringify({ t: "sit", name: "Ali" }))
    await room.webSocketMessage(ws, JSON.stringify({ t: "ready", on: true }))
    await Promise.all(ctx.waitUntilPromises)
    const updates = ws.sent.length
    storage.resetStats()
    await room.webSocketMessage(ws, JSON.stringify({ t: "hello", token: TOKEN_A }))
    await room.webSocketMessage(ws, JSON.stringify({ t: "sit", name: "Ali" }))
    await room.webSocketMessage(ws, JSON.stringify({ t: "ready", on: true }))
    expect(ws.sent).toHaveLength(updates)
    expect(storage.putCalls).toHaveLength(0)
  })

  it("keeps the original host network on a live listing after disconnect and hibernation", async () => {
    const storage = new MockStorage({ room: { ...duelloRoom(), mode: "avrupa" }, code: "ABCDEF" })
    const ctx = new MockDurableObjectState(storage)
    const room = new DuelloRoomCtor(ctx, makeLobbyEnv())
    await ctx.ready
    const host = new MockWebSocket()
    host.serializeAttachment({ token: TOKEN_A, modes: true, clientIp: "host-network" })
    const guest = new MockWebSocket()
    guest.serializeAttachment({ token: TOKEN_B, modes: true, clientIp: "guest-network" })
    ctx.acceptWebSocket(host)
    ctx.acceptWebSocket(guest)
    await room.webSocketMessage(host, JSON.stringify({ t: "sit", name: "Ali" }))
    await room.webSocketMessage(guest, JSON.stringify({ t: "sit", name: "Berk" }))
    await room.webSocketMessage(host, JSON.stringify({ t: "ready", on: true }))
    await room.webSocketClose(host)
    await Promise.all(ctx.waitUntilPromises)

    const wake = new MockDurableObjectState(storage)
    wake.acceptWebSocket(guest)
    const resumed = new DuelloRoomCtor(wake, makeLobbyEnv())
    await wake.ready
    await resumed.webSocketMessage(guest, JSON.stringify({ t: "ready", on: true }))
    await Promise.all(wake.waitUntilPromises)
    expect(JSON.parse(storage.peek<string>("reported")!)).toMatchObject({
      listing: { live: true }, ownerToken: TOKEN_A, clientIp: "host-network",
    })
    expect(JSON.stringify(guest.sent)).not.toContain("host-network")
  })

  it("parallelizes storage.put and schedule inside save()", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(jsonResponse(SAMPLE_DATA))))

    const storage = new MockStorage()
    storage.setDelayOps(true)
    const ctx = new MockDurableObjectState(storage)
    const room = new DuelloRoomCtor(ctx, makeLobbyEnv())
    await ctx.ready

    const origin = "https://save-parallel.example"
    const wsA = await connectPlayer(room, origin, "ABCDEF", TOKEN_A, "superlig")
    await Promise.all(ctx.waitUntilPromises)

    storage.resetStats()
    await room.webSocketMessage(wsA, JSON.stringify({ t: "sit", name: "Ali" }))

    const roomPuts = storage.putCalls.filter((call) => "room" in call)
    expect(roomPuts).toHaveLength(1)
    expect(storage.alarmCalls).toHaveLength(1)
    expect(storage.putAndAlarmOverlapped).toBe(true)
    expect(storage.maxConcurrent).toBeGreaterThanOrEqual(2)
  })

  it("pre-warms on ready transition to pick and swallows pre-warm rejections silently", async () => {
    // 1. Joining alone does not start pre-warming.
    const origin1 = "https://prewarm-fail-fetch.example"
    const fetchSpy = vi
      .fn()
      .mockRejectedValueOnce(new Error("network down"))
      .mockResolvedValue(jsonResponse(SAMPLE_DATA))
    vi.stubGlobal("fetch", fetchSpy)

    const storage1 = new MockStorage()
    const ctx1 = new MockDurableObjectState(storage1)
    const room1 = new DuelloRoomCtor(ctx1, makeLobbyEnv())
    await ctx1.ready

    const res = await room1.fetch(wsUpgradeRequest(`${origin1}/api/duello?oda=ABCDEF&mod=superlig`))
    expect(res.status).toBe(101)
    expect(fetchSpy).not.toHaveBeenCalled()
    await expect(Promise.all(ctx1.waitUntilPromises)).resolves.toBeDefined()

    // 2. Cold isolate woken from hibernation pre-warms when duelloReady transitions phase to "pick".
    const origin2 = "https://prewarm-ready-pick.example"
    const lobbyRoom = duelloRoom()
    lobbyRoom.mode = "superlig"
    const online = new Set([TOKEN_A, TOKEN_B])
    duelloSit(lobbyRoom, TOKEN_A, "Ali", online)
    duelloSit(lobbyRoom, TOKEN_B, "Berk", online)
    duelloReady(lobbyRoom, TOKEN_A, true)

    const readyFetchDeferred = deferred<Response>()
    const readyFetchSpy = vi.fn(() => readyFetchDeferred.promise)
    vi.stubGlobal("fetch", readyFetchSpy)

    const storage2 = new MockStorage({ room: lobbyRoom, origin: origin2, code: "ABCDEF" })
    const ctx2 = new MockDurableObjectState(storage2)
    const room2 = new DuelloRoomCtor(ctx2, makeLobbyEnv())
    await ctx2.ready

    // Attach already-connected sockets directly (simulating Durable Object hibernation wakeup).
    const wsA = new MockWebSocket()
    wsA.serializeAttachment({ token: TOKEN_A, modes: true })
    const wsB = new MockWebSocket()
    wsB.serializeAttachment({ token: TOKEN_B, modes: true })
    ctx2.acceptWebSocket(wsA)
    ctx2.acceptWebSocket(wsB)

    // Ready transition should complete immediately without awaiting the slow pre-warm fetch.
    await room2.webSocketMessage(wsB, JSON.stringify({ t: "ready", on: true }))
    expect(readyFetchSpy).toHaveBeenCalledTimes(1)
    expect(readyFetchSpy).toHaveBeenCalledWith(`${origin2}/data/games/duello.json`)
    expect(storage2.peek<RoomState>("room")?.phase).toBe("pick")

    // Rejecting the background pre-warm must not throw or send an error to clients.
    readyFetchDeferred.reject(new Error("transient edge failure"))
    await expect(Promise.all(ctx2.waitUntilPromises)).resolves.toBeDefined()
    expect(wsB.sent.some((m) => m.t === "error")).toBe(false)
  })

  it("validates team integer and awaits loadData before duelloTick so failed fetches never mutate state", async () => {
    const origin = "https://pick-failure.example"
    const initialRoom = duelloRoom()
    initialRoom.mode = "superlig"
    const online = new Set([TOKEN_A, TOKEN_B])
    duelloSit(initialRoom, TOKEN_A, "Ali", online)
    duelloSit(initialRoom, TOKEN_B, "Berk", online)
    duelloReady(initialRoom, TOKEN_A, true)
    duelloReady(initialRoom, TOKEN_B, true)
    // Player A picked at t = 1_000 -> deadline is 31_000.
    duelloPick(initialRoom, TOKEN_A, 1, 1_000, (a, b) => duelloShared(SAMPLE_DATA, a, b))
    expect(initialRoom.round?.deadline).toBe(1_000 + DUELLO_PICK_SECONDS * 1000)

    const fetchSpy = vi.fn(() => Promise.resolve(new Response("boom", { status: 500 })))
    vi.stubGlobal("fetch", fetchSpy)

    const storage = new MockStorage({ room: initialRoom, origin, code: "ABCDEF" })
    const ctx = new MockDurableObjectState(storage)
    const room = new DuelloRoomCtor(ctx, makeLobbyEnv())
    await ctx.ready

    const wsA = new MockWebSocket()
    wsA.serializeAttachment({ token: TOKEN_A, modes: true })
    const wsB = new MockWebSocket()
    wsB.serializeAttachment({ token: TOKEN_B, modes: true })
    ctx.acceptWebSocket(wsA)
    ctx.acceptWebSocket(wsB)

    // Invalid non-integer team must not trigger loadData.
    vi.spyOn(Date, "now").mockReturnValue(2_000)
    await room.webSocketMessage(wsB, JSON.stringify({ t: "pick", team: 1.5 }))
    expect(fetchSpy).not.toHaveBeenCalled()

    // Now advance past the 30s pick deadline and send a valid pick while loadData fails.
    vi.spyOn(Date, "now").mockReturnValue(40_000)
    storage.resetStats()
    await room.webSocketMessage(wsB, JSON.stringify({ t: "pick", team: 2 }))

    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(wsB.sent[wsB.sent.length - 1]).toEqual({ t: "error", text: "Bir hata oldu, tekrar dene" })
    expect(storage.putCalls).toHaveLength(0)

    // Verify in-memory room was NOT mutated by duelloTick (still round 1, score [0, 0]).
    const visitor = new MockWebSocket()
    visitor.serializeAttachment({ token: null, modes: true })
    ctx.acceptWebSocket(visitor)
    await room.webSocketMessage(visitor, JSON.stringify({ t: "hello", token: TOKEN_B }))
    const lastMsg = visitor.sent[visitor.sent.length - 1]
    expect(lastMsg.t).toBe("state")
    if (lastMsg.t === "state") {
      expect(lastMsg.view.phase).toBe("pick")
      expect(lastMsg.view.score).toEqual([0, 0])
      expect(lastMsg.view.round?.number).toBe(1)
    }
  })

  it("handles concurrent resign arriving while a cold pick awaits loadData without state corruption", async () => {
    const origin = "https://race-resign.example"
    const initialRoom = duelloRoom()
    initialRoom.mode = "superlig"
    const online = new Set([TOKEN_A, TOKEN_B])
    duelloSit(initialRoom, TOKEN_A, "Ali", online)
    duelloSit(initialRoom, TOKEN_B, "Berk", online)
    duelloReady(initialRoom, TOKEN_A, true)
    duelloReady(initialRoom, TOKEN_B, true)

    const fetchDeferred = deferred<Response>()
    vi.stubGlobal("fetch", vi.fn(() => fetchDeferred.promise))

    const storage = new MockStorage({ room: initialRoom, origin, code: "ABCDEF" })
    const ctx = new MockDurableObjectState(storage)
    const room = new DuelloRoomCtor(ctx, makeLobbyEnv())
    await ctx.ready

    const wsA = new MockWebSocket()
    wsA.serializeAttachment({ token: TOKEN_A, modes: true })
    const wsB = new MockWebSocket()
    wsB.serializeAttachment({ token: TOKEN_B, modes: true })
    ctx.acceptWebSocket(wsA)
    ctx.acceptWebSocket(wsB)
    storage.resetStats()

    // Player A starts a pick on a cold cache (suspends on await loadData).
    const pickPromise = room.webSocketMessage(wsA, JSON.stringify({ t: "pick", team: 1 }))

    // While loadData is in-flight, Player B resigns.
    await room.webSocketMessage(wsB, JSON.stringify({ t: "resign" }))
    expect(storage.peek<RoomState>("room")?.phase).toBe("done")
    expect(storage.peek<RoomState>("room")?.result).toEqual({ winner: 0, resigned: true })
    const putsAfterResign = storage.putCalls.length

    // Now resolve loadData; Player A's pick resumes after the match is already done.
    fetchDeferred.resolve(jsonResponse(SAMPLE_DATA))
    await pickPromise

    expect(storage.putCalls.length).toBe(putsAfterResign)
    expect(storage.peek<RoomState>("room")?.phase).toBe("done")
    expect(storage.peek<RoomState>("room")?.result).toEqual({ winner: 0, resigned: true })
    expect(storage.peek<RoomState>("room")?.round).toBeNull()
  })

  it("handles concurrent alarm timeout arriving while a cold pick awaits loadData without interleaving", async () => {
    const origin = "https://race-alarm.example"
    const initialRoom = duelloRoom()
    initialRoom.mode = "superlig"
    const online = new Set([TOKEN_A, TOKEN_B])
    duelloSit(initialRoom, TOKEN_A, "Ali", online)
    duelloSit(initialRoom, TOKEN_B, "Berk", online)
    duelloReady(initialRoom, TOKEN_A, true)
    duelloReady(initialRoom, TOKEN_B, true)
    duelloPick(initialRoom, TOKEN_A, 1, 1_000, (a, b) => duelloShared(SAMPLE_DATA, a, b))

    const fetchDeferred = deferred<Response>()
    vi.stubGlobal("fetch", vi.fn(() => fetchDeferred.promise))

    const storage = new MockStorage({ room: initialRoom, origin, code: "ABCDEF" })
    const ctx = new MockDurableObjectState(storage)
    const room = new DuelloRoomCtor(ctx, makeLobbyEnv())
    await ctx.ready

    const wsA = new MockWebSocket()
    wsA.serializeAttachment({ token: TOKEN_A, modes: true })
    const wsB = new MockWebSocket()
    wsB.serializeAttachment({ token: TOKEN_B, modes: true })
    ctx.acceptWebSocket(wsA)
    ctx.acceptWebSocket(wsB)
    storage.resetStats()

    // Current time is past round 1 deadline (31_000).
    vi.spyOn(Date, "now").mockReturnValue(35_000)

    // Player B sends a pick on a cold cache: suspends on loadData BEFORE duelloTick runs.
    const pickPromise = room.webSocketMessage(wsB, JSON.stringify({ t: "pick", team: 2 }))

    // While loadData is in-flight, the round 1 deadline alarm fires.
    await room.alarm()
    const afterAlarm = storage.peek<RoomState>("room")
    expect(afterAlarm?.score).toEqual([1, 0])
    expect(afterAlarm?.last?.reason).toBe("pick")
    expect(afterAlarm?.round?.number).toBe(2)

    // Now resolve loadData: Player B's pick resumes cleanly in round 2 with no double-tick or lost score.
    fetchDeferred.resolve(jsonResponse(SAMPLE_DATA))
    await pickPromise

    const finalRoom = storage.peek<RoomState>("room")
    expect(finalRoom?.score).toEqual([1, 0])
    expect(finalRoom?.last?.reason).toBe("pick")
    expect(finalRoom?.round?.number).toBe(2)
    expect(finalRoom?.round?.teams).toEqual([null, 2])
    expect(finalRoom?.phase).toBe("pick")
  })

  it("silently ignores JSON null, arrays, and primitives in webSocketMessage without throwing", async () => {
    const storage = new MockStorage()
    const ctx = new MockDurableObjectState(storage)
    const room = new DuelloRoomCtor(ctx, makeLobbyEnv())
    await ctx.ready

    const ws = new MockWebSocket()
    ws.serializeAttachment({ token: TOKEN_A, modes: true })
    ctx.acceptWebSocket(ws)
    storage.resetStats()

    for (const payload of ["null", "[]", "true", "123", '"str"']) {
      await expect(room.webSocketMessage(ws, payload)).resolves.toBeUndefined()
    }

    expect(ws.sent).toHaveLength(0)
    expect(storage.putCalls).toHaveLength(0)
  })

  it("fetches only picked per-club shards in Avrupa mode, caches them, and embeds playerNames in DuelloView without leaking active answers", async () => {
    const origin = "https://avrupa-shards.example"
    const clubShards: Record<string, [number, number, string][]> = {
      "1": [
        [10, 50, "Mauro Icardi"],
        [12, 30, "Hakan Şükür"],
        [15, 10, "Club One Only"],
      ],
      "2": [
        [10, 20, "Mauro Icardi"],
        [12, 100, "Hakan Şükür"],
      ],
    }
    const fetchSpy = vi.fn((url: string) => {
      const match = String(url).match(/\/data\/games\/duello-avrupa\/(\d+)\.json$/)
      if (match && clubShards[match[1]]) return Promise.resolve(jsonResponse(clubShards[match[1]]))
      return Promise.resolve(new Response("Not found", { status: 404 }))
    })
    vi.stubGlobal("fetch", fetchSpy)

    const storage = new MockStorage()
    const ctx = new MockDurableObjectState(storage)
    const room = new DuelloRoomCtor(ctx, makeLobbyEnv())
    await ctx.ready

    // Upgrade & sit in Avrupa mode: zero monolithic duello-avrupa.json fetch.
    const wsA = await connectPlayer(room, origin, "ABCDEF", TOKEN_A, "avrupa")
    const wsB = await connectPlayer(room, origin, "ABCDEF", TOKEN_B, "avrupa")
    const wsSpectator = await connectPlayer(room, origin, "ABCDEF", "cccccccc-cccc-cccc-cccc-cccccccccccc", "avrupa")
    expect(fetchSpy).not.toHaveBeenCalled()

    await room.webSocketMessage(wsA, JSON.stringify({ t: "sit", name: "Ali" }))
    await room.webSocketMessage(wsB, JSON.stringify({ t: "sit", name: "Berk" }))
    await room.webSocketMessage(wsA, JSON.stringify({ t: "ready", on: true }))
    await room.webSocketMessage(wsB, JSON.stringify({ t: "ready", on: true }))
    expect(fetchSpy).not.toHaveBeenCalled()

    // A spectator must never start roster loading or trigger a new room update.
    const updates = wsA.sent.length
    await room.webSocketMessage(wsSpectator, JSON.stringify({ t: "pick", team: 1 }))
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(wsA.sent).toHaveLength(updates)

    // Unknown club ID returns 404 and is ignored without error.
    await room.webSocketMessage(wsA, JSON.stringify({ t: "pick", team: 9999 }))
    expect(fetchSpy).toHaveBeenCalledWith(`${origin}/data/games/duello-avrupa/9999.json`)
    expect(wsA.sent.some((m) => m.t === "error")).toBe(false)

    // Player A picks club 1 -> fetches club 1 shard only.
    await room.webSocketMessage(wsA, JSON.stringify({ t: "pick", team: 1 }))
    expect(fetchSpy).toHaveBeenCalledWith(`${origin}/data/games/duello-avrupa/1.json`)

    // Player B picks club 2 -> fetches club 2 shard only (club 1 is cached).
    await room.webSocketMessage(wsB, JSON.stringify({ t: "pick", team: 2 }))
    expect(fetchSpy).toHaveBeenCalledWith(`${origin}/data/games/duello-avrupa/2.json`)
    expect(fetchSpy).toHaveBeenCalledTimes(3) // 9999, 1, 2

    // During guess phase, active round answers must NOT be leaked in playerNames.
    const guessPhaseMsg = wsSpectator.sent[wsSpectator.sent.length - 1]
    expect(guessPhaseMsg.t).toBe("state")
    if (guessPhaseMsg.t === "state") {
      expect(guessPhaseMsg.view.phase).toBe("guess")
      expect(guessPhaseMsg.view.playerNames).toBeUndefined()
    }

    // Player A submits a wrong guess (player 99 not in either club, name provided by client).
    await room.webSocketMessage(wsA, JSON.stringify({ t: "guess", player: 99, name: "Lionel Messi" }))
    const afterWrongMsg = wsSpectator.sent[wsSpectator.sent.length - 1]
    expect(afterWrongMsg.t).toBe("state")
    if (afterWrongMsg.t === "state") {
      expect(afterWrongMsg.view.playerNames).toEqual({ 99: "Lionel Messi" })
      expect(afterWrongMsg.view.round?.guesses[0]).toEqual({ player: 99, ok: false, name: "Lionel Messi" })
    }

    // Player B submits a correct guess (player 10) -> server uses authoritative club shard name and reveals all answers.
    await room.webSocketMessage(wsB, JSON.stringify({ t: "guess", player: 10, name: "Spoofed Name" }))
    const afterWinMsg = wsSpectator.sent[wsSpectator.sent.length - 1]
    expect(afterWinMsg.t).toBe("state")
    if (afterWinMsg.t === "state") {
      expect(afterWinMsg.view.phase).toBe("pick")
      expect(afterWinMsg.view.last?.answers).toEqual([12, 10])
      expect(afterWinMsg.view.last?.answerNames).toBeUndefined()
      expect(afterWinMsg.view.playerNames).toEqual({
        10: "Mauro Icardi",
        12: "Hakan Şükür",
        99: "Lionel Messi",
      })
    }
  })

  it("runs a full Takım × Ülke WebSocket match with role validation, prewarming, and alternating rounds", async () => {
    const origin = "https://ulke-mode.example"
    const ulkeData: DuelloUlkeData = {
      clubs: {
        1: [[10, 80], [11, 20]],
        100: [[10, 40], [12, 60]], // club-only ID (not a nation)
      },
      nations: {
        1: [10, 12],
        200: [11], // nation-only ID (not a club)
      },
    }
    const fetchSpy = vi.fn((url: string) => {
      if (url === `${origin}/data/games/duello-ulke.json`) return Promise.resolve(jsonResponse(ulkeData))
      return Promise.resolve(new Response("Not found", { status: 404 }))
    })
    vi.stubGlobal("fetch", fetchSpy)

    const storage = new MockStorage()
    const ctx = new MockDurableObjectState(storage)
    const room = new DuelloRoomCtor(ctx, makeLobbyEnv())
    await ctx.ready

    const wsA = await connectPlayer(room, origin, "ULKE22", TOKEN_A, "ulke")
    // Joining by code does not know the room mode yet.
    const wsB = await connectPlayer(room, origin, "ULKE22", TOKEN_B, "superlig&ulke=1")

    // Pre-modes client (no ?mod= param) cannot sit in an ulke room
    const legacyWs = await connectPlayer(room, origin, "ULKE22", "cccccccc-cccc-cccc-cccc-cccccccccccc")
    await room.webSocketMessage(legacyWs, JSON.stringify({ t: "sit", name: "Old" }))
    const oldTab = await connectPlayer(room, origin, "ULKE22", "dddddddd-dddd-dddd-dddd-dddddddddddd", "superlig")
    await room.webSocketMessage(oldTab, JSON.stringify({ t: "sit", name: "Old tab" }))
    expect(oldTab.sent.at(-1)).toMatchObject({ t: "error", text: expect.stringContaining("yenile") })
    expect(storage.peek<RoomState>("room")?.seats).toEqual([null, null])

    await room.webSocketMessage(wsA, JSON.stringify({ t: "sit", name: "Ali" }))
    await room.webSocketMessage(wsB, JSON.stringify({ t: "sit", name: "Berk" }))
    await room.webSocketMessage(wsA, JSON.stringify({ t: "ready", on: true }))
    await room.webSocketMessage(wsB, JSON.stringify({ t: "ready", on: true }))
    await Promise.all(ctx.waitUntilPromises)

    // Prewarm fetched duello-ulke.json once
    expect(fetchSpy).toHaveBeenCalledWith(`${origin}/data/games/duello-ulke.json`)
    expect(fetchSpy).toHaveBeenCalledTimes(1)

    // Round 1 (odd): A must pick a club, B must pick a nation.
    // Nation-only ID 200 rejected for A; club-only ID 100 rejected for B.
    await room.webSocketMessage(wsA, JSON.stringify({ t: "pick", team: 200 }))
    await room.webSocketMessage(wsB, JSON.stringify({ t: "pick", team: 100 }))
    expect(storage.peek<RoomState>("room")?.round?.teams).toEqual([null, null])

    // Valid picks with colliding numeric ID 1 (club 1 × nation 1)
    await room.webSocketMessage(wsA, JSON.stringify({ t: "pick", team: 1 }))
    await room.webSocketMessage(wsB, JSON.stringify({ t: "pick", team: 1 }))
    const round1State = wsA.sent[wsA.sent.length - 1]
    expect(round1State.t).toBe("state")
    if (round1State.t === "state") {
      expect(round1State.view.mode).toBe("ulke")
      expect(round1State.view.phase).toBe("guess")
      expect(round1State.view.round?.teams).toEqual([1, 1])
      expect(round1State.view.used).toEqual([[1], []])
      expect(round1State.view.usedNations).toEqual([[], [1]])
    }

    // A guesses 10 -> wins round 1, advances to round 2
    await room.webSocketMessage(wsA, JSON.stringify({ t: "guess", player: 10 }))
    expect(storage.peek<RoomState>("room")?.round?.number).toBe(2)

    // Round 2 (even): A must pick a nation, B must pick a club.
    // Club-only ID 100 rejected for A; nation-only ID 200 rejected for B.
    await room.webSocketMessage(wsA, JSON.stringify({ t: "pick", team: 100 }))
    await room.webSocketMessage(wsB, JSON.stringify({ t: "pick", team: 200 }))
    expect(storage.peek<RoomState>("room")?.round?.teams).toEqual([null, null])

    // Valid swapped picks: A picks nation 1 (no collision with A's used club 1), B picks club 100 -> answers [12, 10]
    await room.webSocketMessage(wsA, JSON.stringify({ t: "pick", team: 1 }))
    await room.webSocketMessage(wsB, JSON.stringify({ t: "pick", team: 100 }))
    const round2State = wsB.sent[wsB.sent.length - 1]
    expect(round2State.t).toBe("state")
    if (round2State.t === "state") {
      expect(round2State.view.phase).toBe("guess")
      expect(round2State.view.round?.number).toBe(2)
      expect(round2State.view.round?.teams).toEqual([1, 100])
      expect(round2State.view.used).toEqual([[1], [100]])
      expect(round2State.view.usedNations).toEqual([[1], [1]])
    }
    await room.webSocketMessage(wsB, JSON.stringify({ t: "guess", player: 12 }))
    expect(storage.peek<RoomState>("room")?.score).toEqual([1, 1])
    expect(storage.peek<RoomState>("room")?.round?.number).toBe(3)

    // Club 100 has no players from nation 200. Swap without overwriting the last result.
    await room.webSocketMessage(wsA, JSON.stringify({ t: "pick", team: 100 }))
    await room.webSocketMessage(wsB, JSON.stringify({ t: "pick", team: 200 }))
    for (const ws of [wsA, wsB]) {
      expect(ws.sent.at(-1)).toMatchObject({
        t: "state",
        view: {
          notice: "none", rejected: [100, 200], rejectedRound: 3,
          score: [1, 1], last: { number: 2, winner: 1 },
          round: { number: 4, teams: [null, null], deadline: null },
        },
      })
    }
    expect(storage.alarm).toBeNull()
    // Each seat can use the other seat's previous picks with the new roles.
    await room.webSocketMessage(wsA, JSON.stringify({ t: "pick", team: 200 }))
    await room.webSocketMessage(wsB, JSON.stringify({ t: "pick", team: 1 }))
    expect(storage.peek<RoomState>("room")).toMatchObject({
      phase: "guess", round: { number: 4, teams: [200, 1], answers: [11] },
    })
  })

  it("drops a stale round-1 nation pick in Takım × Ülke if an alarm advances to round 2 while loading data", async () => {
    const origin = "https://ulke-race-alarm.example"
    const ulkeData: DuelloUlkeData = {
      clubs: { 1: [[10, 50]], 2: [[10, 30]] },
      nations: { 1: [10], 2: [10] },
    }
    const initialRoom = duelloRoom()
    initialRoom.mode = "ulke"
    const online = new Set([TOKEN_A, TOKEN_B])
    duelloSit(initialRoom, TOKEN_A, "Ali", online)
    duelloSit(initialRoom, TOKEN_B, "Berk", online)
    duelloReady(initialRoom, TOKEN_A, true)
    duelloReady(initialRoom, TOKEN_B, true)
    // Round 1: Seat 0 picked club 1 at t = 1_000 -> deadline = 31_000
    duelloPick(initialRoom, TOKEN_A, 1, 1_000, () => [10])

    const fetchDeferred = deferred<Response>()
    vi.stubGlobal("fetch", vi.fn(() => fetchDeferred.promise))

    const storage = new MockStorage({ room: initialRoom, origin, code: "ULKE33" })
    const ctx = new MockDurableObjectState(storage)
    const room = new DuelloRoomCtor(ctx, makeLobbyEnv())
    await ctx.ready

    const wsA = new MockWebSocket()
    wsA.serializeAttachment({ token: TOKEN_A, modes: true })
    const wsB = new MockWebSocket()
    wsB.serializeAttachment({ token: TOKEN_B, modes: true })
    ctx.acceptWebSocket(wsA)
    ctx.acceptWebSocket(wsB)

    vi.spyOn(Date, "now").mockReturnValue(35_000)

    // Seat 1 sends a round-1 NATION pick (2) while cold fetch is pending.
    const pickPromise = room.webSocketMessage(wsB, JSON.stringify({ t: "pick", team: 2 }))
    // Alarm fires -> advances to round 2 where Seat 1's role is now TEAM.
    await room.alarm()
    expect(storage.peek<RoomState>("room")?.round?.number).toBe(2)

    fetchDeferred.resolve(jsonResponse(ulkeData))
    await pickPromise

    // Stale round-1 nation pick must NOT be applied to round 2's team slot.
    const finalRoom = storage.peek<RoomState>("room")
    expect(finalRoom?.round?.number).toBe(2)
    expect(finalRoom?.round?.teams).toEqual([null, null])
  })
})
