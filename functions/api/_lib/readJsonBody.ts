export type ReadJsonBodyResult =
  | { ok: true; body: Record<string, unknown> }
  | { ok: false; reason: "too_large" | "invalid_json" }

function parseContentLength(headerValue: string | null): number | null {
  if (headerValue === null) return null
  const trimmed = headerValue.trim()
  if (!/^\d+$/.test(trimmed)) return null
  return Number(trimmed)
}

export async function readJsonBody(
  request: Request,
  maxBytes: number,
): Promise<ReadJsonBodyResult> {
  const declaredLength = parseContentLength(request.headers.get("content-length"))
  if (declaredLength !== null && declaredLength > maxBytes) {
    return { ok: false, reason: "too_large" }
  }

  if (!request.body) {
    return { ok: false, reason: "invalid_json" }
  }

  let reader: ReadableStreamDefaultReader<Uint8Array>
  try {
    reader = request.body.getReader()
  } catch {
    return { ok: false, reason: "invalid_json" }
  }

  const chunks: Uint8Array[] = []
  let totalBytes = 0

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue

      const chunk = value instanceof Uint8Array ? value : new Uint8Array(value)
      totalBytes += chunk.byteLength
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {})
        return { ok: false, reason: "too_large" }
      }
      chunks.push(chunk)
    }
  } catch {
    await reader.cancel().catch(() => {})
    return { ok: false, reason: "invalid_json" }
  } finally {
    reader.releaseLock()
  }

  const buffer = new Uint8Array(totalBytes)
  let offset = 0
  for (const chunk of chunks) {
    buffer.set(chunk, offset)
    offset += chunk.byteLength
  }

  let text: string
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(buffer)
  } catch {
    return { ok: false, reason: "invalid_json" }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, reason: "invalid_json" }
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { ok: false, reason: "invalid_json" }
  }

  return { ok: true, body: parsed as Record<string, unknown> }
}
