#!/usr/bin/env node
// Downloads Süper Lig tables and club league stats from Transfermarkt into pipeline/.cache.
// Usage: node pipeline/superlig/fetch.mjs [--from 1985] [--to 2026] [--refresh 2026] [--fixtures]

import fs from "node:fs/promises"
import path from "node:path"
import { setTimeout as sleep } from "node:timers/promises"

const BASE = "https://www.transfermarkt.com"
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
const CACHE = path.resolve("pipeline/.cache/tm")
const DELAY_MS = 2500

function option(name, fallback) {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : fallback
}

const from = Number(option("--from", "1985"))
const to = Number(option("--to", "2026"))
const refresh = new Set(String(option("--refresh", "")).split(",").filter(Boolean).map(Number))

async function exists(file) {
  try {
    await fs.access(file)
    return true
  } catch {
    return false
  }
}

async function get(url, file, season, marker = '<table class="items">') {
  if (!refresh.has(season) && (await exists(file))) return fs.readFile(file, "utf8")
  for (let attempt = 1; attempt <= 6; attempt += 1) {
    await sleep(DELAY_MS + Math.random() * 1000)
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": UA, "Accept-Language": "en-US,en;q=0.9" },
        signal: AbortSignal.timeout(30_000),
      })
      const body = await res.text()
      if (res.ok && body.includes(marker)) {
        await fs.mkdir(path.dirname(file), { recursive: true })
        await fs.writeFile(file, body)
        return body
      }
      console.error(`[fetch] ${res.status} ${url} (attempt ${attempt})`)
    } catch (error) {
      console.error(`[fetch] ${error.message} ${url} (attempt ${attempt})`)
    }
    await sleep(attempt * 15_000)
  }
  throw new Error(`failed: ${url}`)
}

function tableClubs(html, season) {
  const clubs = new Map()
  const re = new RegExp(`href="/([^/"]+)/spielplan/verein/(\\d+)/saison_id/${season}"`, "g")
  for (const match of html.matchAll(re)) clubs.set(match[2], match[1])
  return [...clubs].map(([id, slug]) => ({ id, slug }))
}

for (let season = from; season <= to; season += 1) {
  const tableFile = path.join(CACHE, `table-${season}.html`)
  const html = await get(`${BASE}/super-lig/tabelle/wettbewerb/TR1/saison_id/${season}`, tableFile, season)
  if (process.argv.includes("--fixtures")) {
    await get(
      `${BASE}/super-lig/gesamtspielplan/wettbewerb/TR1/saison_id/${season}`,
      path.join(CACHE, `fixtures-${season}.html`),
      season,
      "spielbericht"
    )
  }
  const clubs = tableClubs(html, season)
  console.log(`[fetch] ${season}: ${clubs.length} clubs`)
  for (const club of clubs) {
    const file = path.join(CACHE, `club-${season}-${club.id}.html`)
    await get(`${BASE}/${club.slug}/leistungsdaten/verein/${club.id}/reldata/TR1%26${season}/plus/1`, file, season)
  }
}
console.log("[fetch] done")
