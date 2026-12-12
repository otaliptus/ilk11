export const onRequest: PagesFunction = async (context) => {
  const response = await context.next()

  if (response.status === 101 || (response as Response & { webSocket?: unknown }).webSocket) {
    return response
  }

  const headers = new Headers(response.headers)
  headers.set("X-Content-Type-Options", "nosniff")
  headers.set("X-Frame-Options", "DENY")
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin")
  if (!headers.has("Cache-Control")) {
    headers.set("Cache-Control", "no-store")
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}
