interface Env {
  DUELLO?: DurableObjectNamespace
  DUELLO_LOBBY?: DurableObjectNamespace
}

const CODE = /^[A-HJ-NP-Z2-9]{6}$/
const LIST_CACHE_SECONDS = 3
const LIST_CACHE_CONTROL = `public, max-age=${LIST_CACHE_SECONDS}, s-maxage=${LIST_CACHE_SECONDS}`

// /api/duello?liste=1: the public room list, with Avrupa rooms when &avrupa=1. /api/duello?oda=CODE: a room's WebSocket.
export const onRequestGet: PagesFunction<Env> = async ({ env, request, waitUntil }) => {
  const url = new URL(request.url)
  const params = url.searchParams
  if (params.has("liste")) {
    if (!env.DUELLO_LOBBY) return new Response("Not found", { status: 404 })
    const avrupa = params.has("avrupa")
    const cacheUrl = new URL(`${url.origin}${url.pathname}`)
    cacheUrl.searchParams.set("liste", "1")
    if (avrupa) cacheUrl.searchParams.set("avrupa", "1")
    const cacheKey = new Request(cacheUrl.toString(), { method: "GET" })
    const cache = typeof caches !== "undefined" ? (caches as CacheStorage & { default?: Cache }).default : undefined
    if (cache) {
      const cached = await cache.match(cacheKey)
      if (cached) return cached
    }
    const list = avrupa ? "https://lobby/list?avrupa=1" : "https://lobby/list"
    const res = await env.DUELLO_LOBBY.get(env.DUELLO_LOBBY.idFromName("lobby")).fetch(list)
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
  return env.DUELLO.get(env.DUELLO.idFromName(code)).fetch(request)
}
