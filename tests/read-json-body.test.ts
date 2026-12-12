import http from "node:http"
import { Readable } from "node:stream"
import { afterEach, describe, expect, it, vi } from "vitest"

// Dynamic paths keep functions/ out of root tsc --noEmit (which excludes them and has no @cloudflare/workers-types).
const READER_MODULE = "../functions/api/_lib/readJsonBody"
const SCORES_MODULE = "../functions/api/scores"
const LEADERBOARD_MODULE = "../functions/api/leaderboard"

type ReadJsonBodyResult =
  | { ok: true; body: Record<string, unknown> }
  | { ok: false; reason: "too_large" | "invalid_json" }

type ReadJsonBodyFn = (request: Request, maxBytes: number) => Promise<ReadJsonBodyResult>
type PagesHandler = (context: { env: { DB: MockDB }; request: Request }) => Promise<Response>

interface MockDB {
  prepare: ReturnType<typeof vi.fn>
  run: ReturnType<typeof vi.fn>
}

function createMockDB(): MockDB {
  const run = vi.fn().mockResolvedValue({ meta: { changes: 1 } })
  const bind = vi.fn().mockReturnValue({ run })
  const prepare = vi.fn().mockReturnValue({ bind })
  return { prepare, run }
}

function turkeyDateKey(time: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(time))
}

function createChunkedStream(chunks: Uint8Array[], hooks?: { onPull?: () => void; onCancel?: () => void }) {
  let index = 0
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      hooks?.onPull?.()
      if (index < chunks.length) {
        controller.enqueue(chunks[index++])
      } else {
        controller.close()
      }
    },
    cancel() {
      hooks?.onCancel?.()
    },
  })
}

function createStreamingRequest(
  url: string,
  chunks: Uint8Array[],
  headers: Record<string, string> = {},
  hooks?: { onPull?: () => void; onCancel?: () => void },
): Request {
  const stream = createChunkedStream(chunks, hooks)
  const init: RequestInit & { duplex: "half" } = {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: stream,
    duplex: "half",
  }
  return new Request(url, init)
}

function splitIntoChunks(bytes: Uint8Array, chunkSize: number): Uint8Array[] {
  const result: Uint8Array[] = []
  for (let i = 0; i < bytes.byteLength; i += chunkSize) {
    result.push(bytes.subarray(i, Math.min(i + chunkSize, bytes.byteLength)))
  }
  return result
}

function makeValidScoresPayload(extraPadding = 0): Record<string, unknown> {
  const base: Record<string, unknown> = {
    game: "ilk11",
    nickname: "Şampiyon",
    device_id: "123e4567-e89b-12d3-a456-426614174000",
    game_date: turkeyDateKey(Date.now()),
    difficulty: "easy",
    game_id: 1,
    match_name: "Galatasaray - Fenerbahçe",
    solved: 11,
    total_attempts: 15,
    failed: 0,
    is_complete: true,
  }
  if (extraPadding > 0) {
    base.pad = "A".repeat(extraPadding)
  }
  return base
}

function makeValidLeaderboardPayload(extraPadding = 0): Record<string, unknown> {
  const base: Record<string, unknown> = {
    game: "kesisim",
    game_date: turkeyDateKey(Date.now()),
    device_id: "123e4567-e89b-12d3-a456-426614174000",
    nickname: "Gökhan",
    score: 9,
  }
  if (extraPadding > 0) {
    base.pad = "A".repeat(extraPadding)
  }
  return base
}

function padJsonToExactBytes(base: Record<string, unknown>, targetBytes: number): Uint8Array {
  const encoder = new TextEncoder()
  const template = encoder.encode(JSON.stringify({ ...base, pad: "" }))
  const padLen = targetBytes - template.byteLength
  if (padLen < 0) {
    throw new Error(`Base payload (${template.byteLength} bytes) exceeds target (${targetBytes} bytes)`)
  }
  const bytes = encoder.encode(JSON.stringify({ ...base, pad: "A".repeat(padLen) }))
  if (bytes.byteLength !== targetBytes) {
    throw new Error(`Expected ${targetBytes} bytes, got ${bytes.byteLength}`)
  }
  return bytes
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe("readJsonBody helper", () => {
  it("parses valid fixed-length and multi-chunk UTF-8 JSON objects", async () => {
    const { readJsonBody } = (await import(READER_MODULE)) as { readJsonBody: ReadJsonBodyFn }
    const encoder = new TextEncoder()
    const payload = { nickname: "Çağrı Şen", score: 10 }
    const bytes = encoder.encode(JSON.stringify(payload))

    // Split into 2-byte chunks so multi-byte UTF-8 characters span chunk boundaries.
    const req = createStreamingRequest("https://example.com/api/test", splitIntoChunks(bytes, 2))
    const result = await readJsonBody(req, bytes.byteLength)

    expect(result).toEqual({ ok: true, body: payload })
  })

  it("enforces exact byte boundary and cancels stream immediately on overflow", async () => {
    const { readJsonBody } = (await import(READER_MODULE)) as { readJsonBody: ReadJsonBodyFn }
    const encoder = new TextEncoder()
    const jsonParseSpy = vi.spyOn(JSON, "parse")

    // Turkish characters are 2 bytes each in UTF-8; ensure byte length (not string length) is enforced.
    const exactBytes = encoder.encode('{"a":"şş"}')
    expect(exactBytes.byteLength).toBe(12)

    const atLimitReq = createStreamingRequest("https://example.com/api/test", splitIntoChunks(exactBytes, 4))
    expect(await readJsonBody(atLimitReq, 12)).toEqual({ ok: true, body: { a: "şş" } })

    jsonParseSpy.mockClear()
    let pulls = 0
    let canceled = false
    const chunks = [
      new Uint8Array(6).fill(65),
      new Uint8Array(7).fill(65), // total 13 > 12
      new Uint8Array(100).fill(65),
    ]
    const overLimitReq = createStreamingRequest("https://example.com/api/test", chunks, {}, {
      onPull: () => {
        pulls += 1
      },
      onCancel: () => {
        canceled = true
      },
    })

    const result = await readJsonBody(overLimitReq, 12)
    expect(result).toEqual({ ok: false, reason: "too_large" })
    expect(canceled).toBe(true)
    expect(pulls).toBeLessThanOrEqual(2)
    expect(jsonParseSpy).not.toHaveBeenCalled()
  })

  it("rejects via Content-Length fast path without reading the stream", async () => {
    const { readJsonBody } = (await import(READER_MODULE)) as { readJsonBody: ReadJsonBodyFn }
    const req = createStreamingRequest(
      "https://example.com/api/test",
      [new TextEncoder().encode('{"ok":true}')],
      { "Content-Length": "9999" },
    )
    const getReaderSpy = vi.spyOn(req.body!, "getReader")

    const result = await readJsonBody(req, 128)
    expect(result).toEqual({ ok: false, reason: "too_large" })
    expect(getReaderSpy).not.toHaveBeenCalled()
    expect(req.bodyUsed).toBe(false)
  })

  it("treats missing, spoofed, and non-numeric Content-Length as unknown and enforces stream limit", async () => {
    const { readJsonBody } = (await import(READER_MODULE)) as { readJsonBody: ReadJsonBodyFn }
    const encoder = new TextEncoder()

    for (const headerValue of ["10", "invalid", "", "-5", "12.5"]) {
      let canceled = false
      const oversized = encoder.encode(JSON.stringify({ pad: "A".repeat(256) }))
      const req = createStreamingRequest(
        "https://example.com/api/test",
        splitIntoChunks(oversized, 32),
        { "Content-Length": headerValue },
        {
          onCancel: () => {
            canceled = true
          },
        },
      )
      const result = await readJsonBody(req, 64)
      expect(result).toEqual({ ok: false, reason: "too_large" })
      expect(canceled).toBe(true)
    }

    // Valid small payload with non-numeric Content-Length should still parse cleanly.
    const small = encoder.encode('{"ok":true}')
    const validReq = createStreamingRequest("https://example.com/api/test", [small], {
      "Content-Length": "invalid",
    })
    expect(await readJsonBody(validReq, 64)).toEqual({ ok: true, body: { ok: true } })
  })

  it("returns invalid_json for null body, invalid UTF-8, malformed JSON, and non-object JSON", async () => {
    const { readJsonBody } = (await import(READER_MODULE)) as { readJsonBody: ReadJsonBodyFn }
    const encoder = new TextEncoder()

    const nullBodyReq = new Request("https://example.com/api/test", { method: "POST" })
    expect(await readJsonBody(nullBodyReq, 128)).toEqual({ ok: false, reason: "invalid_json" })

    const badUtf8Req = createStreamingRequest("https://example.com/api/test", [new Uint8Array([0xff, 0xfe])])
    expect(await readJsonBody(badUtf8Req, 128)).toEqual({ ok: false, reason: "invalid_json" })

    for (const raw of ["", "{bad", "null", "[]", '"hello"', "42", "true"]) {
      const req = createStreamingRequest("https://example.com/api/test", [encoder.encode(raw)])
      expect(await readJsonBody(req, 128)).toEqual({ ok: false, reason: "invalid_json" })
    }
  })
})

describe("POST /api/scores bounded streaming JSON reader", () => {
  it("returns 413 for chunked 32 KiB payload without Content-Length and skips JSON.parse and D1 writes", async () => {
    const { onRequestPost } = (await import(SCORES_MODULE)) as { onRequestPost: PagesHandler }
    const db = createMockDB()
    const jsonParseSpy = vi.spyOn(JSON, "parse")
    let canceled = false

    const payloadBytes = new TextEncoder().encode(JSON.stringify(makeValidScoresPayload(32_768)))
    const req = createStreamingRequest(
      "https://example.com/api/scores",
      splitIntoChunks(payloadBytes, 2048),
      {},
      {
        onCancel: () => {
          canceled = true
        },
      },
    )

    const res = await onRequestPost({ env: { DB: db }, request: req })
    expect(res.status).toBe(413)
    expect(canceled).toBe(true)
    expect(jsonParseSpy).not.toHaveBeenCalled()
    expect(db.prepare).not.toHaveBeenCalled()
    expect(await res.json()).toEqual({ error: "İstek çok büyük" })
  })

  it("returns 413 for spoofed small or non-numeric Content-Length on oversized body", async () => {
    const { onRequestPost } = (await import(SCORES_MODULE)) as { onRequestPost: PagesHandler }
    const payloadBytes = new TextEncoder().encode(JSON.stringify(makeValidScoresPayload(9_000)))

    for (const contentLength of ["10", "invalid"]) {
      const db = createMockDB()
      const req = createStreamingRequest(
        "https://example.com/api/scores",
        splitIntoChunks(payloadBytes, 1024),
        { "Content-Length": contentLength },
      )
      const res = await onRequestPost({ env: { DB: db }, request: req })
      expect(res.status).toBe(413)
      expect(db.prepare).not.toHaveBeenCalled()
      expect(await res.json()).toEqual({ error: "İstek çok büyük" })
    }
  })

  it("accepts valid fixed-length and chunked payloads at or below 8192 bytes", async () => {
    const { onRequestPost } = (await import(SCORES_MODULE)) as { onRequestPost: PagesHandler }
    const exactBytes = padJsonToExactBytes(makeValidScoresPayload(), 8_192)

    const dbChunked = createMockDB()
    const chunkedReq = createStreamingRequest(
      "https://example.com/api/scores",
      splitIntoChunks(exactBytes, 512),
    )
    const chunkedRes = await onRequestPost({ env: { DB: dbChunked }, request: chunkedReq })
    expect(chunkedRes.status).toBe(200)
    expect(await chunkedRes.json()).toEqual({ success: true })
    expect(dbChunked.run).toHaveBeenCalledTimes(1)

    const dbFixed = createMockDB()
    const fixedBody = JSON.stringify(makeValidScoresPayload())
    const fixedReq = new Request("https://example.com/api/scores", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": String(new TextEncoder().encode(fixedBody).byteLength),
      },
      body: fixedBody,
    })
    const fixedRes = await onRequestPost({ env: { DB: dbFixed }, request: fixedReq })
    expect(fixedRes.status).toBe(200)
    expect(await fixedRes.json()).toEqual({ success: true })
    expect(dbFixed.run).toHaveBeenCalledTimes(1)
  })

  it("returns 400 with Turkish error message for invalid JSON or non-object payload", async () => {
    const { onRequestPost } = (await import(SCORES_MODULE)) as { onRequestPost: PagesHandler }

    for (const body of ["{not-json", "[]", "null"]) {
      const db = createMockDB()
      const req = new Request("https://example.com/api/scores", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      })
      const res = await onRequestPost({ env: { DB: db }, request: req })
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error: "Geçersiz istek içeriği" })
      expect(db.prepare).not.toHaveBeenCalled()
    }
  })
})

describe("POST /api/leaderboard bounded streaming JSON reader", () => {
  it("returns 413 for chunked 32 KiB payload without Content-Length and skips JSON.parse and D1 writes", async () => {
    const { onRequestPost } = (await import(LEADERBOARD_MODULE)) as { onRequestPost: PagesHandler }
    const db = createMockDB()
    const jsonParseSpy = vi.spyOn(JSON, "parse")
    let canceled = false

    const payloadBytes = new TextEncoder().encode(JSON.stringify(makeValidLeaderboardPayload(32_768)))
    const req = createStreamingRequest(
      "https://example.com/api/leaderboard",
      splitIntoChunks(payloadBytes, 512),
      {},
      {
        onCancel: () => {
          canceled = true
        },
      },
    )

    const res = await onRequestPost({ env: { DB: db }, request: req })
    expect(res.status).toBe(413)
    expect(canceled).toBe(true)
    expect(jsonParseSpy).not.toHaveBeenCalled()
    expect(db.prepare).not.toHaveBeenCalled()
    expect(await res.json()).toEqual({ error: "İstek çok büyük" })
  })

  it("returns 413 for spoofed small or non-numeric Content-Length on oversized body", async () => {
    const { onRequestPost } = (await import(LEADERBOARD_MODULE)) as { onRequestPost: PagesHandler }
    const payloadBytes = new TextEncoder().encode(JSON.stringify(makeValidLeaderboardPayload(3_000)))

    for (const contentLength of ["10", "invalid"]) {
      const db = createMockDB()
      const req = createStreamingRequest(
        "https://example.com/api/leaderboard",
        splitIntoChunks(payloadBytes, 512),
        { "Content-Length": contentLength },
      )
      const res = await onRequestPost({ env: { DB: db }, request: req })
      expect(res.status).toBe(413)
      expect(db.prepare).not.toHaveBeenCalled()
      expect(await res.json()).toEqual({ error: "İstek çok büyük" })
    }
  })

  it("accepts valid fixed-length and chunked payloads at or below 2048 bytes", async () => {
    const { onRequestPost } = (await import(LEADERBOARD_MODULE)) as { onRequestPost: PagesHandler }
    const exactBytes = padJsonToExactBytes(makeValidLeaderboardPayload(), 2_048)

    const dbChunked = createMockDB()
    const chunkedReq = createStreamingRequest(
      "https://example.com/api/leaderboard",
      splitIntoChunks(exactBytes, 256),
    )
    const chunkedRes = await onRequestPost({ env: { DB: dbChunked }, request: chunkedReq })
    expect(chunkedRes.status).toBe(200)
    expect(await chunkedRes.json()).toEqual({ success: true })
    expect(dbChunked.run).toHaveBeenCalledTimes(1)

    const dbFixed = createMockDB()
    const fixedBody = JSON.stringify(makeValidLeaderboardPayload())
    const fixedReq = new Request("https://example.com/api/leaderboard", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Content-Length": String(new TextEncoder().encode(fixedBody).byteLength),
      },
      body: fixedBody,
    })
    const fixedRes = await onRequestPost({ env: { DB: dbFixed }, request: fixedReq })
    expect(fixedRes.status).toBe(200)
    expect(await fixedRes.json()).toEqual({ success: true })
    expect(dbFixed.run).toHaveBeenCalledTimes(1)
  })

  it("returns 400 with Turkish error message for invalid JSON or non-object payload", async () => {
    const { onRequestPost } = (await import(LEADERBOARD_MODULE)) as { onRequestPost: PagesHandler }

    for (const body of ["{not-json", "[]", "null"]) {
      const db = createMockDB()
      const req = new Request("https://example.com/api/leaderboard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      })
      const res = await onRequestPost({ env: { DB: db }, request: req })
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error: "Geçersiz istek" })
      expect(db.prepare).not.toHaveBeenCalled()
    }
  })
})

describe("HTTP/1.1 Transfer-Encoding: chunked integration", () => {
  it("rejects 32 KiB chunked requests with 413 and accepts valid chunked requests with 200 on both endpoints", async () => {
    const { onRequestPost: scoresPost } = (await import(SCORES_MODULE)) as { onRequestPost: PagesHandler }
    const { onRequestPost: leaderboardPost } = (await import(LEADERBOARD_MODULE)) as {
      onRequestPost: PagesHandler
    }
    const db = createMockDB()

    const server = http.createServer(async (req, res) => {
      try {
        const headers = new Headers()
        for (const [key, value] of Object.entries(req.headers)) {
          if (typeof value === "string") headers.set(key, value)
          else if (Array.isArray(value)) headers.set(key, value.join(", "))
        }
        const webReq = new Request(`http://127.0.0.1${req.url ?? "/"}`, {
          method: req.method,
          headers,
          body: Readable.toWeb(req) as ReadableStream<Uint8Array>,
          duplex: "half",
        } as RequestInit & { duplex: "half" })

        const handler = req.url === "/api/scores" ? scoresPost : leaderboardPost
        const response = await handler({ env: { DB: db }, request: webReq })
        res.statusCode = response.status
        res.setHeader("Content-Type", response.headers.get("Content-Type") ?? "application/json")
        res.end(await response.text())
      } catch (err) {
        res.statusCode = 500
        res.end(JSON.stringify({ error: String(err) }))
      }
    })

    await new Promise<void>((resolve, reject) => {
      server.once("error", reject)
      server.listen(0, "127.0.0.1", resolve)
    })
    const address = server.address()
    const port = typeof address === "object" && address ? address.port : 0

    const sendChunked = (path: string, body: string) =>
      new Promise<{ status: number; body: string }>((resolve, reject) => {
        const req = http.request(
          {
            hostname: "127.0.0.1",
            port,
            path,
            method: "POST",
            headers: { "Content-Type": "application/json", "Transfer-Encoding": "chunked" },
          },
          (res) => {
            const chunks: Buffer[] = []
            res.on("data", (c: Buffer) => chunks.push(c))
            res.on("end", () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") }))
          },
        )
        req.on("error", reject)
        // Write in chunks to exercise real HTTP/1.1 chunked framing.
        for (let i = 0; i < body.length; i += 1024) {
          req.write(body.slice(i, i + 1024))
        }
        req.end()
      })

    try {
      const oversizedScores = await sendChunked("/api/scores", JSON.stringify(makeValidScoresPayload(32_768)))
      expect(oversizedScores.status).toBe(413)
      expect(JSON.parse(oversizedScores.body)).toEqual({ error: "İstek çok büyük" })

      const oversizedLeaderboard = await sendChunked(
        "/api/leaderboard",
        JSON.stringify(makeValidLeaderboardPayload(32_768)),
      )
      expect(oversizedLeaderboard.status).toBe(413)
      expect(JSON.parse(oversizedLeaderboard.body)).toEqual({ error: "İstek çok büyük" })
      expect(db.prepare).not.toHaveBeenCalled()

      const validScores = await sendChunked("/api/scores", JSON.stringify(makeValidScoresPayload()))
      expect(validScores.status).toBe(200)
      expect(JSON.parse(validScores.body)).toEqual({ success: true })

      const validLeaderboard = await sendChunked("/api/leaderboard", JSON.stringify(makeValidLeaderboardPayload()))
      expect(validLeaderboard.status).toBe(200)
      expect(JSON.parse(validLeaderboard.body)).toEqual({ success: true })
      expect(db.run).toHaveBeenCalledTimes(2)
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  })
})
