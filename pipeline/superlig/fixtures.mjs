#!/usr/bin/env node
// Downloads Süper Lig fixtures with final scores from Transfermarkt into pipeline/.cache/tm
// and writes data/superlig/fixtures.json.
// Usage: node pipeline/superlig/fixtures.mjs [--from 2000] [--to 2025]

import fs from "node:fs/promises"
import path from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import * as cheerio from "cheerio"

const BASE = "https://www.transfermarkt.com"
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
const CACHE = path.resolve("pipeline/.cache/tm")
const OUT = path.resolve("data/superlig/fixtures.json")

function option(name, fallback) {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : fallback
}

async function get(url, file) {
  try {
    return await fs.readFile(file, "utf8")
  } catch {}
  for (let attempt = 1; attempt <= 6; attempt += 1) {
    await sleep(2500 + Math.random() * 1000)
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": UA, "Accept-Language": "en-US,en;q=0.9" },
        signal: AbortSignal.timeout(30_000),
      })
      const body = await res.text()
      if (res.ok && body.includes("spielbericht")) {
        await fs.mkdir(path.dirname(file), { recursive: true })
        await fs.writeFile(file, body)
        return body
      }
      console.error(`[fixtures] ${res.status} ${url} (attempt ${attempt})`)
    } catch (error) {
      console.error(`[fixtures] ${error.message} ${url} (attempt ${attempt})`)
    }
    await sleep(attempt * 15_000)
  }
  throw new Error(`failed: ${url}`)
}

export function parseFixtures(html, season) {
  const $ = cheerio.load(html)
  const matches = []
  $("div.box").each((_, box) => {
    const round = Number($(box).find(".content-box-headline").first().text().match(/(\d+)\.\s*Matchday/)?.[1] ?? 0)
    if (!round) return
    let date = null
    $(box)
      .find("table tbody tr")
      .each((__, tr) => {
        const cells = $(tr).children("td")
        if (cells.length < 7) return
        const day = $(cells[0]).text().match(/(\d{2})\/(\d{2})\/(\d{2})/)
        if (day) date = `20${day[3]}-${day[2]}-${day[1]}`
        const score = $(cells[4]).text().trim().match(/^(\d+):(\d+)$/)
        const clubs = $(tr)
          .find('a[href*="/verein/"]')
          .map((___, a) => Number($(a).attr("href").match(/\/verein\/(\d+)/)?.[1] ?? 0))
          .get()
          .filter(Boolean)
        const match = Number($(tr).find('a[href*="/spielbericht/"]').attr("href")?.match(/spielbericht\/(\d+)/)?.[1] ?? 0)
        if (!score || clubs.length < 2 || !match) return
        matches.push({ season, round, date, home: clubs[0], away: clubs.at(-1), hg: Number(score[1]), ag: Number(score[2]), match })
      })
  })
  return matches
}

async function main() {
  const from = Number(option("--from", "2000"))
  const to = Number(option("--to", "2025"))
  const all = []
  for (let season = from; season <= to; season += 1) {
    const html = await get(
      `${BASE}/super-lig/gesamtspielplan/wettbewerb/TR1/saison_id/${season}`,
      path.join(CACHE, `fixtures-${season}.html`)
    )
    const matches = parseFixtures(html, season)
    all.push(...matches)
    console.log(`[fixtures] ${season}: ${matches.length}`)
  }
  await fs.writeFile(OUT, `[\n${all.map((row) => JSON.stringify(row)).join(",\n")}\n]\n`)
  console.log(`[fixtures] ${all.length} matches`)
}

if (import.meta.url === `file://${process.argv[1]}`) await main()
