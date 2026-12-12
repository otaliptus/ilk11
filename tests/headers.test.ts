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
    expect(duelloPaths).toEqual(["/data/games/duello.json", "/data/games/duello-avrupa/*"])

    for (const duelloPath of duelloPaths) {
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
})
