interface Env {
  DUELLO?: DurableObjectNamespace
}

const CODE = /^[A-HJ-NP-Z2-9]{6}$/

export const onRequestGet: PagesFunction<Env> = async ({ env, request }) => {
  if (!env.DUELLO) return new Response("Not found", { status: 404 })
  const code = new URL(request.url).searchParams.get("oda") ?? ""
  if (!CODE.test(code)) return new Response("Not found", { status: 404 })
  if (request.headers.get("Upgrade") !== "websocket") return new Response("WebSocket gerekli", { status: 426 })
  return env.DUELLO.get(env.DUELLO.idFromName(code)).fetch(request)
}
