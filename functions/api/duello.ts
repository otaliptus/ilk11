interface Env {
  DUELLO?: DurableObjectNamespace
  DUELLO_LOBBY?: DurableObjectNamespace
}

const CODE = /^[A-HJ-NP-Z2-9]{6}$/

// /api/duello?liste=1: the public room list, with Avrupa rooms when &avrupa=1. /api/duello?oda=CODE: a room's WebSocket.
export const onRequestGet: PagesFunction<Env> = async ({ env, request }) => {
  const params = new URL(request.url).searchParams
  if (params.has("liste")) {
    if (!env.DUELLO_LOBBY) return new Response("Not found", { status: 404 })
    const list = params.has("avrupa") ? "https://lobby/list?avrupa=1" : "https://lobby/list"
    const res = await env.DUELLO_LOBBY.get(env.DUELLO_LOBBY.idFromName("lobby")).fetch(list)
    return new Response(res.body, { status: res.status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } })
  }
  if (!env.DUELLO) return new Response("Not found", { status: 404 })
  const code = params.get("oda") ?? ""
  if (!CODE.test(code)) return new Response("Not found", { status: 404 })
  if (request.headers.get("Upgrade") !== "websocket") return new Response("WebSocket gerekli", { status: 426 })
  return env.DUELLO.get(env.DUELLO.idFromName(code)).fetch(request)
}
