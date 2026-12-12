// One Durable Object per room, plus one DuelloLobby that keeps the public room list.
// Pages forwards /api/duello?oda=CODE and /api/duello?liste=1 here (see functions/api/duello.ts).
// Deploy: cd workers/duello && npx wrangler deploy

import {
  DUELLO_CODE,
  DUELLO_DATA,
  DUELLO_LIST_TTL_MS,
  type DuelloClientMessage,
  type DuelloClubRow,
  type DuelloData,
  type DuelloListing,
  type DuelloRoom as Room,
  type DuelloServerMessage,
  duelloAvrupaClubFile,
  duelloGuess,
  duelloList,
  duelloListing,
  duelloPick,
  duelloQuit,
  duelloReady,
  duelloResign,
  duelloRoom,
  duelloSetMode,
  duelloShared,
  duelloSharedRosters,
  duelloSit,
  duelloStand,
  duelloTick,
  duelloView,
  seatOf,
} from "../../lib/games/duello"

const IDLE_MS = 12 * 60 * 60 * 1000
const LOBBY_FLUSH_MS = 3000
const MAX_MESSAGE = 512
const TOKEN = /^[a-f0-9-]{36}$/
const CLIENT_IP_HEADER = "X-Duello-Client-Ip"
const LOBBY_STORAGE_MAX = 500
const MAX_OPEN_PER_TOKEN = 1
const MAX_OPEN_PER_IP = 4

type LobbyOwnerMeta = { token: string; ip?: string }
type LobbyUpdatePayload = {
  code: string
  listing: Omit<DuelloListing, "at"> | null
  ownerToken?: string
  clientIp?: string
}
type StoredLobbyRoom = DuelloListing & {
  ownerToken?: string
  clientIp?: string
}

function toPublicListing(room: StoredLobbyRoom): DuelloListing {
  const listing: DuelloListing = {
    code: room.code,
    live: room.live,
    names: room.names,
    score: room.score,
    watchers: room.watchers,
    at: room.at,
  }
  if (room.mode !== undefined) listing.mode = room.mode
  return listing
}

function sameListing(a: DuelloListing, b: Omit<DuelloListing, "at">): boolean {
  return (
    a.mode === b.mode &&
    a.live === b.live &&
    a.watchers === b.watchers &&
    a.names[0] === b.names[0] &&
    a.names[1] === b.names[1] &&
    a.score[0] === b.score[0] &&
    a.score[1] === b.score[1]
  )
}

let superligDataCache: { origin: string; data: Promise<DuelloData> } | null = null
const avrupaClubCache = new Map<string, Promise<DuelloClubRow[] | null>>()
const avrupaClubResolved = new Map<string, DuelloClubRow[]>()

function loadSuperligData(origin: string): Promise<DuelloData> {
  if (superligDataCache && superligDataCache.origin === origin) return superligDataCache.data
  const file = DUELLO_DATA.superlig
  const data = fetch(`${origin}/data/games/${file}`).then((res) => {
    if (!res.ok) throw new Error(`${file} ${res.status}`)
    return res.json() as Promise<DuelloData>
  })
  data.catch(() => {
    if (superligDataCache?.data === data) superligDataCache = null
  })
  superligDataCache = { origin, data }
  return data
}

function loadAvrupaClub(origin: string, club: number): Promise<DuelloClubRow[] | null> {
  const key = `${origin}:${club}`
  const cached = avrupaClubCache.get(key)
  if (cached) return cached
  const file = duelloAvrupaClubFile(club)
  const promise = fetch(`${origin}/data/games/${file}`).then((res) => {
    if (res.status === 404) return null
    if (!res.ok) throw new Error(`${file} ${res.status}`)
    return res.json() as Promise<DuelloClubRow[]>
  }).then((rows) => {
    if (rows) avrupaClubResolved.set(key, rows)
    else avrupaClubCache.delete(key)
    return rows
  })
  promise.catch(() => {
    if (avrupaClubCache.get(key) === promise) avrupaClubCache.delete(key)
  })
  avrupaClubCache.set(key, promise)
  return promise
}

function findCachedAvrupaPlayerName(origin: string, teams: [number | null, number | null], player: number): string | undefined {
  for (const team of teams) {
    if (team === null) continue
    const roster = avrupaClubResolved.get(`${origin}:${team}`)
    if (!roster) continue
    for (const [id, , name] of roster) {
      if (id === player) return name
    }
  }
  return undefined
}

// modes: the page sends its mode, so it can play Avrupa rooms. Pages from before modes cannot sit in one.
type Attachment = { token: string | null; modes?: boolean; clientIp?: string | null }
type Env = { LOBBY: DurableObjectNamespace }

export class DuelloRoom {
  private room: Room = duelloRoom()
  private origin = ""
  private code = ""
  private reported = ""

  constructor(
    private ctx: DurableObjectState,
    private env: Env
  ) {
    ctx.blockConcurrencyWhile(async () => {
      const stored = await ctx.storage.get(["room", "origin", "code", "reported"])
      this.room = (stored.get("room") as Room | undefined) ?? duelloRoom()
      this.origin = (stored.get("origin") as string | undefined) ?? ""
      this.code = (stored.get("code") as string | undefined) ?? ""
      this.reported = (stored.get("reported") as string | undefined) ?? ""
    })
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const code = url.searchParams.get("oda") ?? ""
    if (!DUELLO_CODE.test(code)) return new Response("Not found", { status: 404 })
    if (request.headers.get("Upgrade") !== "websocket") return new Response("WebSocket gerekli", { status: 426 })
    const updates: Record<string, unknown> = {}
    if (this.origin !== url.origin || this.code !== code) {
      this.origin = url.origin
      this.code = code
      updates.origin = this.origin
      updates.code = code
    }
    if (duelloSetMode(this.room, url.searchParams.get("mod"))) updates.room = this.room
    this.prewarm()
    const pair = new WebSocketPair()
    const [client, server] = [pair[0], pair[1]]
    this.ctx.acceptWebSocket(server)
    const clientIp = request.headers.get(CLIENT_IP_HEADER)?.trim() || null
    const attachment: Attachment = clientIp
      ? { token: null, modes: url.searchParams.has("mod"), clientIp }
      : { token: null, modes: url.searchParams.has("mod") }
    server.serializeAttachment(attachment)
    const pending: Promise<unknown>[] = [this.schedule()]
    if (Object.keys(updates).length > 0) pending.push(this.ctx.storage.put(updates))
    await Promise.all(pending)
    this.broadcast()
    return new Response(null, { status: 101, webSocket: client })
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== "string" || raw.length > MAX_MESSAGE) return
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      return
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return
    const message = parsed as DuelloClientMessage
    const attachment = ws.deserializeAttachment() as Attachment
    if (message.t === "hello") {
      if (typeof message.token !== "string" || !TOKEN.test(message.token)) return
      ws.serializeAttachment({ ...attachment, token: message.token } satisfies Attachment)
      this.broadcast()
      return
    }
    const token = attachment?.token
    if (!token) return
    const mode = this.room.mode ?? "superlig"
    let superligData: DuelloData | null = null
    let avrupaRosters: Map<number, DuelloClubRow[]> | null = null
    if (message.t === "pick" && Number.isInteger(message.team)) {
      try {
        if (mode === "superlig") {
          superligData = await loadSuperligData(this.origin)
        } else if (message.team > 0) {
          avrupaRosters = new Map()
          const needed = new Set<number>([message.team])
          const own = seatOf(this.room, token)
          const otherTeam = own !== null ? this.room.round?.teams[own === 0 ? 1 : 0] : null
          if (otherTeam !== null && otherTeam !== undefined) needed.add(otherTeam)
          const fetched = await Promise.all([...needed].map(async (club) => [club, await loadAvrupaClub(this.origin, club)] as const))
          for (const [club, roster] of fetched) {
            if (roster) avrupaRosters.set(club, roster)
          }
          // If the opponent picked a different club while we awaited, fetch it too.
          const currentOther = own !== null ? this.room.round?.teams[own === 0 ? 1 : 0] : null
          if (currentOther !== null && currentOther !== undefined && !avrupaRosters.has(currentOther)) {
            const roster = await loadAvrupaClub(this.origin, currentOther)
            if (roster) avrupaRosters.set(currentOther, roster)
          }
        }
      } catch {
        this.send(ws, { t: "error", text: "Bir hata oldu, tekrar dene" })
        return
      }
    }
    const now = Date.now()
    const ticked = duelloTick(this.room, now)
    let changed = false
    try {
      switch (message.t) {
        case "sit":
          if (this.room.mode === "avrupa" && !attachment?.modes) break
          changed = duelloSit(this.room, token, message.name, this.online())
          break
        case "stand":
          changed = duelloStand(this.room, token)
          break
        case "ready":
          changed = duelloReady(this.room, token, message.on === true)
          if (changed && this.room.phase === "pick") this.prewarm()
          break
        case "quit":
          changed = duelloQuit(this.room, token)
          break
        case "resign":
          changed = duelloResign(this.room, token)
          break
        case "pick": {
          if (mode === "superlig") {
            if (!superligData || !superligData.clubs[message.team]) break
            changed = duelloPick(this.room, token, message.team, now, (a, b) => duelloShared(superligData, a, b))
          } else {
            if (!avrupaRosters || !avrupaRosters.has(message.team)) break
            changed = duelloPick(this.room, token, message.team, now, (a, b) => {
              const left = avrupaRosters.get(a)
              const right = avrupaRosters.get(b)
              return left && right ? duelloSharedRosters(left, right) : []
            })
          }
          break
        }
        case "guess": {
          if (!Number.isInteger(message.player)) break
          const cachedName =
            mode === "avrupa" && this.room.round
              ? findCachedAvrupaPlayerName(this.origin, this.room.round.teams, message.player)
              : undefined
          changed = duelloGuess(this.room, token, message.player, now, cachedName ?? message.name)
          break
        }
      }
    } catch {
      this.send(ws, { t: "error", text: "Bir hata oldu, tekrar dene" })
      return
    }
    if (!changed && !ticked) return
    await this.save()
    this.broadcast()
  }

  async webSocketClose(ws: WebSocket) {
    await this.closed(ws)
  }

  async webSocketError(ws: WebSocket) {
    await this.closed(ws)
  }

  async alarm() {
    const deadline = this.room.round?.deadline
    if (deadline) {
      duelloTick(this.room, Date.now())
      await this.save()
      this.broadcast()
      return
    }
    if (this.sockets().length === 0) {
      await this.ctx.storage.deleteAll()
      this.room = duelloRoom()
      this.origin = ""
      this.code = ""
      this.reported = ""
    }
  }

  private async closed(ws: WebSocket) {
    try {
      ws.close()
    } catch {
      // already closed
    }
    await this.schedule(ws)
    this.broadcast(ws)
  }

  private sockets(skip?: WebSocket): WebSocket[] {
    return this.ctx.getWebSockets().filter((ws) => ws !== skip && ws.readyState === 1)
  }

  private online(skip?: WebSocket): Set<string> {
    const tokens = new Set<string>()
    for (const ws of this.sockets(skip)) {
      const token = (ws.deserializeAttachment() as Attachment | null)?.token
      if (token) tokens.add(token)
    }
    return tokens
  }

  private prewarm() {
    if (!this.origin || (this.room.mode ?? "superlig") !== "superlig") return
    const work = loadSuperligData(this.origin).catch(() => {})
    this.ctx.waitUntil(work)
  }

  private async save() {
    await Promise.all([this.ctx.storage.put("room", this.room), this.schedule()])
  }

  // The next deadline, or a cleanup once everyone has left.
  private async schedule(skip?: WebSocket) {
    const deadline = this.room.round?.deadline
    if (deadline) await this.ctx.storage.setAlarm(deadline)
    else if (this.sockets(skip).length === 0) await this.ctx.storage.setAlarm(Date.now() + IDLE_MS)
    else await this.ctx.storage.deleteAlarm()
  }

  private broadcast(skip?: WebSocket) {
    const sockets = this.sockets(skip)
    const online = this.online(skip)
    const seated = new Set(this.room.seats.flatMap((seat) => (seat ? [seat.token] : [])))
    const watchers = sockets.filter((ws) => {
      const token = (ws.deserializeAttachment() as Attachment | null)?.token
      return !token || !seated.has(token)
    }).length
    const now = Date.now()
    for (const ws of sockets) {
      const token = (ws.deserializeAttachment() as Attachment | null)?.token ?? null
      this.send(ws, { t: "state", view: duelloView(this.room, token, online, watchers, now) })
    }
    if (this.code) {
      const listing = duelloListing(this.room, this.code, online, sockets.length, watchers)
      const meta = listing && !listing.live ? this.openListingMeta(sockets, online) : undefined
      this.report(listing, meta)
    }
  }

  private openListingMeta(sockets: WebSocket[], online: Set<string>): LobbyOwnerMeta | undefined {
    const host = this.room.seats.find((seat) => seat && online.has(seat.token))
    if (!host) return undefined
    let ip: string | undefined
    for (const ws of sockets) {
      const attachment = ws.deserializeAttachment() as Attachment | null
      if (attachment?.token === host.token && attachment.clientIp) {
        ip = attachment.clientIp
        break
      }
    }
    return ip ? { token: host.token, ip } : { token: host.token }
  }

  // Tells the room list about changes; null takes the room off it.
  private report(listing: Omit<DuelloListing, "at"> | null, meta?: LobbyOwnerMeta) {
    const payload: LobbyUpdatePayload = meta
      ? { code: this.code, listing, ownerToken: meta.token, ...(meta.ip ? { clientIp: meta.ip } : {}) }
      : { code: this.code, listing }
    const body = JSON.stringify(payload)
    if (body === this.reported) return
    this.reported = body
    const lobby = this.env.LOBBY.get(this.env.LOBBY.idFromName("lobby"))
    const work = lobby
      .fetch("https://lobby/update", { method: "POST", body })
      .then((res) => {
        if (res.ok) {
          if (this.reported === body) return this.ctx.storage.put("reported", body)
        } else if (this.reported === body) {
          this.reported = ""
          return this.ctx.storage.delete("reported")
        }
      })
      .catch(() => {
        if (this.reported === body) {
          this.reported = ""
          return this.ctx.storage.delete("reported").catch(() => {})
        }
      })
    this.ctx.waitUntil?.(work)
  }

  private send(ws: WebSocket, message: DuelloServerMessage) {
    try {
      ws.send(JSON.stringify(message))
    } catch {
      // socket went away
    }
  }
}

type CachedList = { body: string; expiresAt: number }

export class DuelloLobby {
  private rooms = new Map<string, StoredLobbyRoom>()
  private dirty = false
  private pendingFlush?: Promise<void>
  private listCache: { avrupa: CachedList | null; superlig: CachedList | null } = {
    avrupa: null,
    superlig: null,
  }

  constructor(
    private ctx: DurableObjectState,
    _env: unknown
  ) {
    ctx.blockConcurrencyWhile(async () => {
      for (const room of (await ctx.storage.get<StoredLobbyRoom[]>("rooms")) ?? []) this.rooms.set(room.code, room)
    })
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const now = Date.now()
    if (request.method === "GET" && url.pathname === "/list") {
      return this.getListResponse(now, url.searchParams.has("avrupa"))
    }
    if (request.method !== "POST" || url.pathname !== "/update") return new Response("Not found", { status: 404 })
    const { code, listing, ownerToken, clientIp } = (await request.json()) as LobbyUpdatePayload
    if (!DUELLO_CODE.test(code)) return new Response("Bad code", { status: 400 })
    const nextOwnerToken =
      listing && !listing.live && typeof ownerToken === "string" && ownerToken.length > 0 ? ownerToken : undefined
    const nextClientIp =
      listing && !listing.live && typeof clientIp === "string" && clientIp.length > 0 ? clientIp : undefined
    const prev = this.rooms.get(code)
    const changed = listing
      ? !prev ||
        now - prev.at >= DUELLO_LIST_TTL_MS ||
        !sameListing(prev, listing) ||
        prev.ownerToken !== nextOwnerToken ||
        prev.clientIp !== nextClientIp
      : !!prev
    if (changed) {
      this.pruneExpired(now)
      if (listing) {
        const nextRoom: StoredLobbyRoom = {
          ...listing,
          code,
          at: now,
          ...(nextOwnerToken ? { ownerToken: nextOwnerToken } : {}),
          ...(nextClientIp ? { clientIp: nextClientIp } : {}),
        }
        this.rooms.set(code, nextRoom)
        if (!nextRoom.live) this.enforceOpenCaps(code, nextOwnerToken, nextClientIp)
        this.enforceStorageCap(code)
      } else {
        this.rooms.delete(code)
      }
      this.invalidateCache()
      this.dirty = true
    }
    // DuelloRoom persists a successful report, so even duplicates must wait for the batch to be durable.
    if (this.dirty) this.pendingFlush ??= this.flush()
    await this.pendingFlush
    return new Response("ok")
  }

  private pruneExpired(now: number) {
    for (const [code, room] of this.rooms) {
      if (now - room.at >= DUELLO_LIST_TTL_MS) this.rooms.delete(code)
    }
  }

  private enforceOpenCaps(activeCode: string, ownerToken?: string, clientIp?: string) {
    if (ownerToken) {
      const sameToken = [...this.rooms.values()]
        .filter((room) => !room.live && room.ownerToken === ownerToken && room.code !== activeCode)
        .sort((a, b) => a.at - b.at)
      const excess = sameToken.length + 1 - MAX_OPEN_PER_TOKEN
      for (let i = 0; i < excess; i++) this.rooms.delete(sameToken[i].code)
    }
    if (clientIp) {
      const sameIp = [...this.rooms.values()]
        .filter((room) => !room.live && room.clientIp === clientIp && room.code !== activeCode)
        .sort((a, b) => a.at - b.at)
      const excess = sameIp.length + 1 - MAX_OPEN_PER_IP
      for (let i = 0; i < excess; i++) this.rooms.delete(sameIp[i].code)
    }
  }

  private enforceStorageCap(protectedCode: string) {
    if (this.rooms.size <= LOBBY_STORAGE_MAX) return
    const candidates = [...this.rooms.values()]
      .filter((room) => room.code !== protectedCode)
      .sort((a, b) => (a.live ? 1 : 0) - (b.live ? 1 : 0) || a.at - b.at)
    const excess = this.rooms.size - LOBBY_STORAGE_MAX
    for (let i = 0; i < excess && i < candidates.length; i++) {
      this.rooms.delete(candidates[i].code)
    }
  }

  private async flush() {
    try {
      await new Promise<void>((resolve) => setTimeout(resolve, LOBBY_FLUSH_MS))
      while (this.dirty) {
        this.dirty = false
        await this.ctx.storage.put("rooms", [...this.rooms.values()])
      }
    } catch (err) {
      this.dirty = true
      throw err
    } finally {
      this.pendingFlush = undefined
    }
  }

  private invalidateCache() {
    this.listCache.avrupa = null
    this.listCache.superlig = null
  }

  private getListResponse(now: number, avrupa: boolean): Response {
    const key = avrupa ? "avrupa" : "superlig"
    const cached = this.listCache[key]
    if (cached && now < cached.expiresAt) {
      return new Response(cached.body, {
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      })
    }
    const all = [...this.rooms.values()].map(toPublicListing)
    const body = JSON.stringify(duelloList(all, now, avrupa))
    let expiresAt = Number.POSITIVE_INFINITY
    for (const room of all) {
      if (!avrupa && (room.mode ?? "superlig") !== "superlig") continue
      const roomExpiresAt = room.at + DUELLO_LIST_TTL_MS
      if (roomExpiresAt > now && roomExpiresAt < expiresAt) expiresAt = roomExpiresAt
    }
    this.listCache[key] = { body, expiresAt }
    return new Response(body, {
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    })
  }
}

export default {
  fetch: () => new Response("Not found", { status: 404 }),
}
