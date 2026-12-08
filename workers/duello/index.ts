// One Durable Object per room, plus one DuelloLobby that keeps the public room list.
// Pages forwards /api/duello?oda=CODE and /api/duello?liste=1 here (see functions/api/duello.ts).
// Deploy: cd workers/duello && npx wrangler deploy

import {
  DUELLO_CODE,
  type DuelloClientMessage,
  type DuelloData,
  type DuelloListing,
  type DuelloRoom as Room,
  type DuelloServerMessage,
  duelloGuess,
  duelloList,
  duelloListing,
  duelloPick,
  duelloQuit,
  duelloReady,
  duelloResign,
  duelloRoom,
  duelloShared,
  duelloSit,
  duelloStand,
  duelloTick,
  duelloView,
} from "../../lib/games/duello"

const IDLE_MS = 12 * 60 * 60 * 1000
const MAX_MESSAGE = 512
const TOKEN = /^[a-f0-9-]{36}$/

let dataCache: { origin: string; data: Promise<DuelloData> } | null = null

function loadData(origin: string): Promise<DuelloData> {
  if (!dataCache || dataCache.origin !== origin) {
    const data = fetch(`${origin}/data/games/duello.json?t=${Date.now()}`).then((res) => {
      if (!res.ok) throw new Error(`duello.json ${res.status}`)
      return res.json() as Promise<DuelloData>
    })
    data.catch(() => {
      dataCache = null
    })
    dataCache = { origin, data }
  }
  return dataCache.data
}

type Attachment = { token: string | null }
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
      this.room = (await ctx.storage.get<Room>("room")) ?? duelloRoom()
      this.origin = (await ctx.storage.get<string>("origin")) ?? ""
      this.code = (await ctx.storage.get<string>("code")) ?? ""
    })
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const code = url.searchParams.get("oda") ?? ""
    if (!DUELLO_CODE.test(code)) return new Response("Not found", { status: 404 })
    if (request.headers.get("Upgrade") !== "websocket") return new Response("WebSocket gerekli", { status: 426 })
    if (this.origin !== url.origin || this.code !== code) {
      this.origin = url.origin
      this.code = code
      await this.ctx.storage.put({ origin: this.origin, code })
    }
    const pair = new WebSocketPair()
    const [client, server] = [pair[0], pair[1]]
    this.ctx.acceptWebSocket(server)
    server.serializeAttachment({ token: null } satisfies Attachment)
    await this.schedule()
    this.broadcast()
    return new Response(null, { status: 101, webSocket: client })
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== "string" || raw.length > MAX_MESSAGE) return
    let message: DuelloClientMessage
    try {
      message = JSON.parse(raw) as DuelloClientMessage
    } catch {
      return
    }
    const attachment = ws.deserializeAttachment() as Attachment
    if (message.t === "hello") {
      if (typeof message.token !== "string" || !TOKEN.test(message.token)) return
      ws.serializeAttachment({ token: message.token } satisfies Attachment)
      this.broadcast()
      return
    }
    const token = attachment?.token
    if (!token) return
    const now = Date.now()
    const ticked = duelloTick(this.room, now)
    let changed = false
    try {
      switch (message.t) {
        case "sit":
          changed = duelloSit(this.room, token, message.name, this.online())
          break
        case "stand":
          changed = duelloStand(this.room, token)
          break
        case "ready":
          changed = duelloReady(this.room, token, message.on === true)
          break
        case "quit":
          changed = duelloQuit(this.room, token)
          break
        case "resign":
          changed = duelloResign(this.room, token)
          break
        case "pick": {
          if (!Number.isInteger(message.team)) break
          const data = await loadData(this.origin)
          if (!data.clubs[message.team]) break
          changed = duelloPick(this.room, token, message.team, Date.now(), (a, b) => duelloShared(data, a, b))
          break
        }
        case "guess":
          if (!Number.isInteger(message.player)) break
          changed = duelloGuess(this.room, token, message.player, now)
          break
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

  private async save() {
    await this.ctx.storage.put("room", this.room)
    await this.schedule()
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
    if (this.code) this.report(duelloListing(this.room, this.code, online, sockets.length, watchers))
  }

  // Tells the room list about changes; null takes the room off it.
  private report(listing: Omit<DuelloListing, "at"> | null) {
    const body = JSON.stringify({ code: this.code, listing })
    if (body === this.reported) return
    this.reported = body
    const lobby = this.env.LOBBY.get(this.env.LOBBY.idFromName("lobby"))
    lobby.fetch("https://lobby/update", { method: "POST", body }).catch(() => {
      this.reported = ""
    })
  }

  private send(ws: WebSocket, message: DuelloServerMessage) {
    try {
      ws.send(JSON.stringify(message))
    } catch {
      // socket went away
    }
  }
}

export class DuelloLobby {
  private rooms = new Map<string, DuelloListing>()

  constructor(
    private ctx: DurableObjectState,
    _env: unknown
  ) {
    ctx.blockConcurrencyWhile(async () => {
      for (const room of (await ctx.storage.get<DuelloListing[]>("rooms")) ?? []) this.rooms.set(room.code, room)
    })
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const now = Date.now()
    if (request.method === "GET" && url.pathname === "/list") {
      return Response.json(duelloList([...this.rooms.values()], now), { headers: { "Cache-Control": "no-store" } })
    }
    if (request.method !== "POST" || url.pathname !== "/update") return new Response("Not found", { status: 404 })
    const { code, listing } = (await request.json()) as { code: string; listing: Omit<DuelloListing, "at"> | null }
    if (!DUELLO_CODE.test(code)) return new Response("Bad code", { status: 400 })
    if (listing) this.rooms.set(code, { ...listing, code, at: now })
    else this.rooms.delete(code)
    const fresh = duelloList([...this.rooms.values()], now)
    this.rooms = new Map([...fresh.open, ...fresh.live].map((room) => [room.code, room]))
    await this.ctx.storage.put("rooms", [...this.rooms.values()])
    return new Response("ok")
  }
}

export default {
  fetch: () => new Response("Not found", { status: 404 }),
}
