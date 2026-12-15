#!/usr/bin/env node
// Download Turkish Cup performance tables for every club in the game, including seasons in lower divisions.
// Usage: node pipeline/superlig/fetch-cup.mjs [--refresh 2026]
import fs from "node:fs/promises"
import path from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { clubSeasons, cupSeasons, refreshSeason } from "./cup-seasons.mjs"

const cache = path.resolve("pipeline/.cache/cup")
const read = async (name) => JSON.parse(await fs.readFile(`data/superlig/${name}.json`, "utf8"))
const tables = await read("tables")
const clubs = await read("clubs")
const refresh = refreshSeason(tables)
await fs.mkdir(cache, { recursive: true })
const cached = new Set(await fs.readdir(cache))

async function fetchClub(season, club, force = false) {
  const name = `${season}-${club}.html`
  if (cached.has(name) && !force) return
  const url = `https://www.transfermarkt.com/${clubs[club].slug}/leistungsdaten/verein/${club}/reldata/TRP%26${season}/plus/1`
  for (let attempt = 1; attempt <= 4; attempt++) {
    await sleep(2500 + Math.random() * 1000)
    try {
      const response = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36", "Accept-Language": "en-US,en;q=0.9" },
        signal: AbortSignal.timeout(30000),
      })
      const html = await response.text()
      const hasTable = html.includes('<table class="items">')
      const empty = html.includes('<span class="empty">No information</span>')
      if (response.ok && (hasTable || empty)) {
        await fs.writeFile(path.join(cache, name), html)
        return
      }
      console.warn(`[cup] ${name} HTTP ${response.status}`)
      if (response.status === 403 || response.status === 429) throw new Error("Rate limited")
    } catch (error) {
      if (error.message === "Rate limited") throw error
      console.warn(`[cup] ${name} ${error.message}`)
    }
    await sleep(attempt * 15000)
  }
  throw new Error(`Missing Cup table for ${club} in ${season}`)
}

for (const [club, latest] of clubSeasons(tables)) {
  await fetchClub(latest, club, refresh !== null)
  const html = await fs.readFile(path.join(cache, `${latest}-${club}.html`), "utf8")
  const seasons = cupSeasons(html, refresh ?? tables[0].season, tables.at(-1).season)
  if (refresh === null && !seasons.length) throw new Error(`No Cup seasons found for ${club}`)
  for (const season of seasons) {
    if (season !== latest) await fetchClub(season, club, refresh !== null)
  }
  console.log(`[cup] ${clubs[club].name}: ${seasons.length} seasons`)
}
