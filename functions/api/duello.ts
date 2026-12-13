interface Env {
  DUELLO?: DurableObjectNamespace
  DUELLO_LOBBY?: DurableObjectNamespace
}

const CODE = /^[A-HJ-NP-Z2-9]{6}$/
const LIST_CACHE_SECONDS = 3
const LIST_CACHE_CONTROL = `public, max-age=${LIST_CACHE_SECONDS}, s-maxage=${LIST_CACHE_SECONDS}`
const CLIENT_IP_HEADER = "X-Duello-Client-Ip"
const WS_RATE_LIMIT_MAX = 15
const WS_RATE_LIMIT_WINDOW_MS = 60_000
const WS_RATE_LIMIT_MAX_KEYS = 4096

const wsUpgradeWindows = new Map<string, number[]>()

async function hashClientIp(ip: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip))
  return Array.from(new Uint8Array(digest).slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("")
}

function checkWsRateLimit(key: string, now: number): { allowed: boolean; retryAfterSeconds: number } {
  const cutoff = now - WS_RATE_LIMIT_WINDOW_MS
  const existing = wsUpgradeWindows.get(key)
  const recent = existing ? existing.filter((ts) => ts > cutoff) : []
  if (recent.length >= WS_RATE_LIMIT_MAX) {
    wsUpgradeWindows.set(key, recent)
    const retryAfterMs = Math.max(1000, recent[0] + WS_RATE_LIMIT_WINDOW_MS - now)
    return { allowed: false, retryAfterSeconds: Math.ceil(retryAfterMs / 1000) }
  }
  recent.push(now)
  wsUpgradeWindows.delete(key)
  wsUpgradeWindows.set(key, recent)
  if (wsUpgradeWindows.size > WS_RATE_LIMIT_MAX_KEYS) {
    for (const [k, timestamps] of wsUpgradeWindows) {
      if (timestamps.every((ts) => ts <= cutoff)) wsUpgradeWindows.delete(k)
      if (wsUpgradeWindows.size <= WS_RATE_LIMIT_MAX_KEYS) break
    }
    while (wsUpgradeWindows.size > WS_RATE_LIMIT_MAX_KEYS) {
      const oldest = wsUpgradeWindows.keys().next().value
      if (oldest === undefined) break
      wsUpgradeWindows.delete(oldest)
    }
  }
  return { allowed: true, retryAfterSeconds: 0 }
}

// /api/duello?liste=1: the public room list, with Avrupa (&avrupa=1) and Takım × Ülke (&ulke=1) rooms. /api/duello?oda=CODE: a room's WebSocket.
export const onRequestGet: PagesFunction<Env> = async ({ env, request, waitUntil }) => {
  const url = new URL(request.url)
  const params = url.searchParams
  if (params.has("liste")) {
    if (!env.DUELLO_LOBBY) return new Response("Not found", { status: 404 })
    const avrupa = params.has("avrupa")
    const ulke = params.has("ulke")
    const cacheUrl = new URL(`${url.origin}${url.pathname}`)
    cacheUrl.searchParams.set("liste", "1")
    if (avrupa) cacheUrl.searchParams.set("avrupa", "1")
    if (ulke) cacheUrl.searchParams.set("ulke", "1")
    const cacheKey = new Request(cacheUrl.toString(), { method: "GET" })
    const cache = typeof caches !== "undefined" ? (caches as CacheStorage & { default?: Cache }).default : undefined
    if (cache) {
      const cached = await cache.match(cacheKey)
      if (cached) return cached
    }
    const lobbyUrl = new URL("https://lobby/list")
    if (avrupa) lobbyUrl.searchParams.set("avrupa", "1")
    if (ulke) lobbyUrl.searchParams.set("ulke", "1")
    const res = await env.DUELLO_LOBBY.get(env.DUELLO_LOBBY.idFromName("lobby")).fetch(lobbyUrl.toString())
    const response = new Response(res.body, {
      status: res.status,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": res.ok ? LIST_CACHE_CONTROL : "no-store",
      },
    })
    if (cache && res.ok) {
      const put = cache.put(cacheKey, response.clone())
      if (typeof waitUntil === "function") waitUntil(put)
      else await put
    }
    return response
  }
  if (!env.DUELLO) return new Response("Not found", { status: 404 })
  const code = params.get("oda") ?? ""
  if (!CODE.test(code)) return new Response("Not found", { status: 404 })
  if (request.headers.get("Upgrade") !== "websocket") return new Response("WebSocket gerekli", { status: 426 })
  if (request.headers.get("Origin") !== url.origin) {
    return new Response("Geçersiz kaynak", { status: 403 })
  }
  const headers = new Headers(request.headers)
  headers.delete(CLIENT_IP_HEADER)
  const connectingIp = request.headers.get("CF-Connecting-IP")?.trim() ?? ""
  if (connectingIp) {
    const clientIpHash = await hashClientIp(connectingIp)
    const limit = checkWsRateLimit(clientIpHash, Date.now())
    if (!limit.allowed) {
      return new Response("Çok fazla istek, lütfen biraz bekle", {
        status: 429,
        headers: {
          "Retry-After": String(limit.retryAfterSeconds),
          "Cache-Control": "no-store",
        },
      })
    }
    headers.set(CLIENT_IP_HEADER, clientIpHash)
  }
  const forwarded = new Request(request.url, { method: request.method, headers })
  return env.DUELLO.get(env.DUELLO.idFromName(code)).fetch(forwarded)
}
