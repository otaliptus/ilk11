#!/usr/bin/env node
// Downloads each club's season stats (all official competitions) from Transfermarkt into pipeline/.cache/tm-europe.
// One request every 6-8 s; cached pages are skipped, so a stopped run resumes. Transfermarkt blocks faster clients.
// Usage: node pipeline/europe/fetch.mjs [--from 1992] [--to 2026] [--refresh 2026] [--club 141] [--delay 6000]

import fs from "node:fs/promises"
import path from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { gzipSync } from "node:zlib"
import { pageFile } from "./parse.mjs"

const BASE = "https://www.transfermarkt.com"
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
const CACHE = path.resolve(process.env.TM_EUROPE_CACHE ?? "pipeline/.cache/tm-europe")
const CLUBS = path.resolve("data/europe/clubs.json")

function option(name, fallback) {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : fallback
}

const from = Number(option("--from", "1992"))
const to = Number(option("--to", "2026"))
const refresh = new Set(String(option("--refresh", "")).split(",").filter(Boolean).map(Number))
const only = new Set(String(option("--club", "")).split(",").filter(Boolean))
let delay = Number(option("--delay", "6000"))

async function exists(file) {
  try {
    await fs.access(file)
    return true
  } catch {
    return false
  }
}

// A real page for this club and season: a squad table, or Transfermarkt's empty marker for seasons without data.
function valid(body, club, season) {
  if (!body.includes(`/leistungsdaten/verein/${club}/reldata/%26${season}`)) return false
  if (body.includes('<span class="empty">No information</span>')) return true
  const start = body.indexOf('<table class="items">')
  return start >= 0 && body.indexOf("</tbody>", start) > start
}

async function get(club, season) {
  const file = pageFile(CACHE, club, season)
  if (!refresh.has(season) && (await exists(file))) return false
  const url = `${BASE}/x/leistungsdaten/verein/${club}/reldata/%26${season}/plus/0`
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    await sleep(delay + Math.random() * 2000)
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": UA, "Accept-Language": "en-US,en;q=0.9" },
        signal: AbortSignal.timeout(30_000),
      })
      const body = await res.text()
      if (res.ok && valid(body, club, season)) {
        await fs.mkdir(CACHE, { recursive: true })
        await fs.writeFile(file, gzipSync(body))
        return true
      }
      console.error(`[fetch] ${res.status} ${url} (attempt ${attempt})`)
      // Rate limit or Transfermarkt's bot check (405 with x-amzn-waf-action): stop for 30+ minutes, then go slower.
      if (res.status === 429 || res.status === 403 || res.status === 405 || res.headers.has("x-amzn-waf-action")) {
        delay = Math.min(delay + 1000, 12_000)
        await sleep(attempt * 1_800_000)
        continue
      }
    } catch (error) {
      console.error(`[fetch] ${error.message} ${url} (attempt ${attempt})`)
    }
    await sleep(attempt * 30_000)
  }
  throw new Error(`failed: ${url}`)
}

const clubs = Object.keys(JSON.parse(await fs.readFile(CLUBS, "utf8"))).filter((id) => !only.size || only.has(id))
let fetched = 0
for (let season = to; season >= from; season -= 1) {
  for (const club of clubs) if (await get(club, season)) fetched += 1
  console.log(`[fetch] ${season} done, ${fetched} pages fetched`)
}
console.log("[fetch] done")
