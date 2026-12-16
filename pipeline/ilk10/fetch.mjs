#!/usr/bin/env node
// Downloads Süper Lig referee stats, club coach histories and summer transfers from Transfermarkt
// into pipeline/.cache/tm-ilk10, then writes data/ilk10-sources/{referees,coaches,transfers}.json (paid transfers only).
// Usage: node pipeline/ilk10/fetch.mjs [--refresh]

import fs from "node:fs/promises"
import path from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import * as cheerio from "cheerio"

const BASE = "https://www.transfermarkt.com"
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
const CACHE = path.resolve("pipeline/.cache/tm-ilk10")
const OUT = path.resolve("data/ilk10-sources")
const DELAY_MS = 2500
const refresh = process.argv.includes("--refresh")


export async function get(url, file) {
  if (!refresh) {
    try {
      return await fs.readFile(file, "utf8")
    } catch {}
  }
  for (let attempt = 1; attempt <= 6; attempt += 1) {
    await sleep(DELAY_MS + Math.random() * 1000)
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": UA, "Accept-Language": "en-US,en;q=0.9" },
        signal: AbortSignal.timeout(30_000),
      })
      const body = await res.text()
      if (res.ok && body.includes("<table")) {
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

const int = (text) => {
  const value = Number(String(text ?? "").replace(/[^\d]/g, ""))
  return Number.isFinite(value) ? value : 0
}

const date = (text) => {
  const match = String(text ?? "").match(/(\d{2})\/(\d{2})\/(\d{4})/)
  return match ? `${match[3]}-${match[2]}-${match[1]}` : null
}

// "€2.50M" → 2500000, "Loan fee:€1.90M" → null (loans are left out), free/loan/unknown → 0.
function fee(text) {
  const value = String(text ?? "").trim()
  if (/loan/i.test(value)) return null
  const match = value.match(/€([\d.]+)(M|k|Th\.|bn)?/i)
  if (!match) return 0
  const unit = (match[2] ?? "").toLowerCase()
  const multiplier = unit === "m" ? 1e6 : unit === "bn" ? 1e9 : unit ? 1e3 : 1
  return Math.round(Number(match[1]) * multiplier)
}

const idFrom = (href, kind) => Number(String(href ?? "").match(new RegExp(`/${kind}/(\\d+)`))?.[1] ?? 0)

export function parseReferees(html, season) {
  const $ = cheerio.load(html)
  const rows = []
  $("table.items > tbody > tr").each((_, tr) => {
    const cells = $(tr).children("td")
    const link = $(tr).find('a[href*="/profil/schiedsrichter/"]').first()
    const id = idFrom(link.attr("href"), "schiedsrichter")
    if (!id || cells.length < 7) return
    const tail = cells.slice(-5)
    rows.push({
      referee: id,
      name: link.attr("title") || link.text().trim(),
      season,
      matches: int($(tail[0]).text()),
      yellow: int($(tail[1]).text()),
      secondYellow: int($(tail[2]).text()),
      red: int($(tail[3]).text()),
      penalties: int($(tail[4]).text()),
    })
  })
  return rows
}

export function parseCoaches(html, club) {
  const $ = cheerio.load(html)
  const rows = []
  $("table.items").first().find("> tbody > tr").each((_, tr) => {
    const cells = $(tr).children("td")
    const link = $(tr)
      .find('a[href*="/profil/trainer/"]')
      .filter((__, a) => $(a).text().trim() !== "")
      .first()
    const id = idFrom(link.attr("href"), "trainer")
    if (!id || cells.length < 6) return
    const tail = cells.slice(-5)
    rows.push({
      coach: id,
      name: link.attr("title") || link.text().trim(),
      club: Number(club),
      from: date($(tail[0]).text()),
      to: date($(tail[1]).text()),
      matches: int($(tail[3]).text()),
    })
  })
  return rows
}

export function parseTransfers(html, season) {
  const $ = cheerio.load(html)
  const rows = []
  $("div.box").each((_, box) => {
    const club = idFrom($(box).find("h2 a").first().attr("href"), "verein")
    const lists = $(box).find("table")
    if (!club || lists.length < 2) return
    lists.slice(0, 2).each((index, table) => {
      $(table).find("tbody > tr").each((__, tr) => {
        const cells = $(tr).children("td")
        const link = $(tr).find('a[href*="/profil/spieler/"]').first()
        const player = idFrom(link.attr("href"), "spieler")
        if (!player) return
        const other = $(tr).find('a[href*="/verein/"]').last()
        rows.push({
          season,
          direction: index === 0 ? "in" : "out",
          club,
          player,
          name: link.attr("title") || link.text().trim(),
          other: idFrom(other.attr("href"), "verein"),
          otherName: other.attr("title") || other.text().trim(),
          fee: fee($(cells[cells.length - 1]).text()),
        })
      })
    })
  })
  return rows
}

async function main() {
  const tables = JSON.parse(await fs.readFile("data/superlig/tables.json", "utf8"))
  const clubs = JSON.parse(await fs.readFile("data/superlig/clubs.json", "utf8"))
  const lastSeason = Math.max(...tables.map((table) => table.season))
  const referees = []
  const coaches = []
  const transfers = []

  for (const [club, { slug, name }] of Object.entries(clubs)) {
    const url = `${BASE}/${slug}/mitarbeiterhistorie/verein/${club}`
    coaches.push(...parseCoaches(await get(url, path.join(CACHE, `coaches-${club}.html`)), club))
    console.log(`[fetch] coaches ${name}`)
  }
  await fs.mkdir(OUT, { recursive: true })
  await fs.writeFile(path.join(OUT, "coaches.json"), `[\n${coaches.map((row) => JSON.stringify(row)).join(",\n")}\n]\n`)
  for (let season = 1990; season <= lastSeason; season += 1) {
    for (let page = 1; page <= 4; page += 1) {
      const url = `${BASE}/super-lig/schiedsrichter/wettbewerb/TR1/saison_id/${season}/page/${page}`
      const file = path.join(CACHE, page === 1 ? `referees-${season}.html` : `referees-${season}-${page}.html`)
      const rows = parseReferees(await get(url, file), season)
      referees.push(...rows)
      if (rows.length < 25) break
    }
    console.log(`[fetch] referees ${season}`)
  }
  for (let season = 2000; season <= lastSeason; season += 1) {
    const url = `${BASE}/super-lig/transfers/wettbewerb/TR1/saison_id/${season}/s_w/s`
    transfers.push(...parseTransfers(await get(url, path.join(CACHE, `transfers-${season}.html`)), season))
    console.log(`[fetch] transfers ${season}`)
  }

  await fs.mkdir(OUT, { recursive: true })
  const write = (name, rows) =>
    fs.writeFile(path.join(OUT, `${name}.json`), `[\n${rows.map((row) => JSON.stringify(row)).join(",\n")}\n]\n`)
  await write("referees", referees)
  await write("coaches", coaches)
  await write("transfers", transfers.filter((row) => row.fee))
  console.log(`[fetch] referees=${referees.length} coaches=${coaches.length} transfers=${transfers.length}`)
}

if (import.meta.url === `file://${process.argv[1]}`) await main()
