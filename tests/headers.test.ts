import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { DUELLO_DATA } from "@/lib/games/duello"

type HeaderDirective =
  | { type: "detach"; name: string }
  | { type: "set"; name: string; value: string }

type HeaderRule = {
  path: string
  directives: HeaderDirective[]
}

function parseCloudflareHeaders(content: string): HeaderRule[] {
  const rules: HeaderRule[] = []
  let current: HeaderRule | null = null

  for (const rawLine of content.split(/\r?\n/)) {
    const trimmed = rawLine.trim()
    if (!trimmed || trimmed.startsWith("#")) continue

    if (/^\s+/.test(rawLine)) {
      if (!current) {
        throw new Error(`Header directive appeared before any path rule: ${rawLine}`)
      }
      if (trimmed.startsWith("!")) {
        const name = trimmed.slice(1).trim()
        current.directives.push({ type: "detach", name })
      } else {
        const colonIndex = trimmed.indexOf(":")
        if (colonIndex === -1) {
          throw new Error(`Malformed header line: ${rawLine}`)
        }
        const name = trimmed.slice(0, colonIndex).trim()
        const value = trimmed.slice(colonIndex + 1).trim()
        current.directives.push({ type: "set", name, value })
      }
    } else {
      current = { path: trimmed, directives: [] }
      rules.push(current)
    }
  }

  return rules
}

const headersPath = path.join(__dirname, "..", "public", "_headers")
const rules = parseCloudflareHeaders(fs.readFileSync(headersPath, "utf8"))
const ruleByPath = new Map(rules.map((rule) => [rule.path, rule]))

describe("public/_headers", () => {
  it("preserves existing HTML, CSV, static asset, and API Cache-Control rules", () => {
    expect(ruleByPath.get("/*.html")?.directives).toEqual([
      { type: "set", name: "Cache-Control", value: "public, max-age=0, s-maxage=0, must-revalidate" },
    ])
    expect(ruleByPath.get("/")?.directives).toEqual([
      { type: "set", name: "Cache-Control", value: "public, max-age=0, s-maxage=0, must-revalidate" },
    ])
    expect(ruleByPath.get("/easy.csv")?.directives).toEqual([
      { type: "set", name: "Cache-Control", value: "public, max-age=300, s-maxage=300, stale-while-revalidate=60" },
    ])
    expect(ruleByPath.get("/hard.csv")?.directives).toEqual([
      { type: "set", name: "Cache-Control", value: "public, max-age=300, s-maxage=300, stale-while-revalidate=60" },
    ])
    expect(ruleByPath.get("/_next/static/*")?.directives).toEqual([
      { type: "set", name: "Cache-Control", value: "public, max-age=31536000, immutable" },
    ])
    expect(ruleByPath.get("/api/*")?.directives).toEqual([
      { type: "set", name: "Cache-Control", value: "no-store" },
    ])
  })

  it("caches build-versioned /data/* JSON assets immutably", () => {
    expect(ruleByPath.get("/data/*")?.directives).toEqual([
      { type: "set", name: "Cache-Control", value: "public, max-age=31536000, immutable" },
    ])
  })

  it("overrides Worker-fetched Duello JSON files with detach + short TTL after /data/*", () => {
    const dataIndex = rules.findIndex((rule) => rule.path === "/data/*")
    expect(dataIndex).toBeGreaterThanOrEqual(0)

    const duelloPaths = Object.values(DUELLO_DATA).map((file) => `/data/games/${file}`)
    expect(duelloPaths).toEqual(["/data/games/duello.json", "/data/games/duello-avrupa/*", "/data/games/duello-ulke.json"])

    for (const duelloPath of [...duelloPaths, "/data/games/duello-avrupa.json"]) {
      const overrideIndex = rules.findIndex((rule) => rule.path === duelloPath)
      expect(overrideIndex).toBeGreaterThan(dataIndex)
      expect(rules[overrideIndex].directives).toEqual([
        { type: "detach", name: "Cache-Control" },
        {
          type: "set",
          name: "Cache-Control",
          value: "public, max-age=300, s-maxage=300, stale-while-revalidate=60",
        },
      ])
    }
  })

  it("keeps player search indexes on the immutable /data/* rule", () => {
    expect(ruleByPath.has("/data/games/duello-players.json")).toBe(false)
    expect(ruleByPath.has("/data/games/avrupa-players/*")).toBe(false)
    expect(ruleByPath.has("/data/games/avrupa-players.json")).toBe(false)
  })

  it("sets baseline security headers globally on /*", () => {
    expect(ruleByPath.get("/*")?.directives).toEqual([
      { type: "set", name: "X-Frame-Options", value: "DENY" },
      { type: "set", name: "X-Content-Type-Options", value: "nosniff" },
      { type: "set", name: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { type: "set", name: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      {
        type: "set",
        name: "Content-Security-Policy",
        value:
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self' wss://play.otaliptus.com; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'",
      },
    ])
  })
})

// Dynamic path keeps functions/ out of root tsc --noEmit (which excludes it and has no @cloudflare/workers-types).
const API_MIDDLEWARE_MODULE = "../functions/api/_middleware"

describe("functions/api/_middleware.ts", () => {
  it("attaches security headers and default Cache-Control: no-store to API responses", async () => {
    const { onRequest } = await import(API_MIDDLEWARE_MODULE)
    const upstream = Response.json({ ok: true }, { status: 200 })

    const res = await onRequest({
      next: async () => upstream,
    })

    expect(res.status).toBe(200)
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff")
    expect(res.headers.get("X-Frame-Options")).toBe("DENY")
    expect(res.headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin")
    expect(res.headers.get("Cache-Control")).toBe("no-store")
    expect(await res.json()).toEqual({ ok: true })
  })

  it("preserves an existing Cache-Control header set by the downstream handler", async () => {
    const { onRequest } = await import(API_MIDDLEWARE_MODULE)
    const upstream = new Response(JSON.stringify({ open: [], live: [] }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "public, max-age=3, s-maxage=3",
      },
    })

    const res = await onRequest({
      next: async () => upstream,
    })

    expect(res.headers.get("Cache-Control")).toBe("public, max-age=3, s-maxage=3")
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff")
    expect(res.headers.get("X-Frame-Options")).toBe("DENY")
    expect(res.headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin")
  })

  it("returns HTTP 101 WebSocket upgrade responses untouched without cloning", async () => {
    const { onRequest } = await import(API_MIDDLEWARE_MODULE)
    const mockWebSocket = { accept: () => {} }
    const upgradeResponse = {
      status: 101,
      statusText: "Switching Protocols",
      headers: new Headers({ Upgrade: "websocket" }),
      body: null,
      webSocket: mockWebSocket,
    }

    const res = await onRequest({
      next: async () => upgradeResponse,
    })

    expect(res).toBe(upgradeResponse)
    expect(res.webSocket).toBe(mockWebSocket)
    expect(res.headers.has("X-Content-Type-Options")).toBe(false)
  })
})
