// Adds gaps to scheduled Kariyer days from today on that have none yet. Rows are left as scheduled.
// Transfer and injury histories come from Transfermarkt, cached in pipeline/.cache/tm-careers.
// Usage: npx tsx pipeline/games/kariyer-gaps.ts [--all]

import fs from "node:fs"
import path from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import * as cheerio from "cheerio"
import { getTurkeyDateKey } from "@/lib/date"
import type { KariyerPuzzle } from "@/lib/games/types"
import { type Career, type CareerInjury, type CareerMove, kariyerGaps } from "./generate"
import { readSchedule, scheduleFile } from "./schedule-file"

const BASE = "https://www.transfermarkt.com"
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
const CACHE = path.resolve(__dirname, "../.cache/tm-careers")
const TURKEY_FLAG = /\/174\.png/

async function get(url: string, file: string, ok: (body: string) => boolean): Promise<string> {
  if (fs.existsSync(file)) return fs.readFileSync(file, "utf8")
  for (let attempt = 1; attempt <= 6; attempt += 1) {
    await sleep(2500 + Math.random() * 1000)
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": UA, "Accept-Language": "en-US,en;q=0.9" },
        signal: AbortSignal.timeout(30_000),
      })
      const body = await res.text()
      if (res.ok && ok(body)) {
        fs.mkdirSync(CACHE, { recursive: true })
        fs.writeFileSync(file, body)
        return body
      }
      console.error(`[kariyer-gaps] ${res.status} ${url} (attempt ${attempt})`)
    } catch (error) {
      console.error(`[kariyer-gaps] ${(error as Error).message} ${url} (attempt ${attempt})`)
    }
    await sleep(attempt * 15_000)
  }
  throw new Error(`failed: ${url}`)
}

type TmTransfer = {
  dateUnformatted: string
  to: { href: string; clubName: string; countryFlag: string | null; isSpecial: boolean }
}

async function moves(player: number): Promise<CareerMove[]> {
  const body = await get(`${BASE}/ceapi/transferHistory/list/${player}`, path.join(CACHE, `moves-${player}.json`), (text) =>
    text.trim().startsWith("{")
  )
  const transfers = (JSON.parse(body).transfers ?? []) as TmTransfer[]
  return transfers
    .filter((transfer) => /^\d{4}-\d{2}-\d{2}$/.test(transfer.dateUnformatted))
    .map((transfer) => ({
      date: transfer.dateUnformatted,
      club: Number(transfer.to.href.match(/\/verein\/(\d+)/)?.[1] ?? 0),
      name: transfer.to.clubName,
      turkish: TURKEY_FLAG.test(transfer.to.countryFlag ?? ""),
      special: transfer.to.isSpecial,
    }))
    .sort((a, b) => a.date.localeCompare(b.date))
}

async function injuries(player: number): Promise<CareerInjury[]> {
  const list: CareerInjury[] = []
  for (let page = 1; page <= 5; page += 1) {
    const html = await get(
      `${BASE}/player/verletzungen/spieler/${player}/page/${page}`,
      path.join(CACHE, `injuries-${player}-${page}.html`),
      (text) => text.includes("<title>")
    )
    const $ = cheerio.load(html)
    const rows = $("table.items > tbody > tr")
    const date = (text: string) => {
      const match = text.match(/(\d{2})\/(\d{2})\/(\d{4})/)
      return match ? `${match[3]}-${match[2]}-${match[1]}` : ""
    }
    rows.each((_, tr) => {
      const cells = $(tr).children("td")
      const from = date($(cells[2]).text())
      if (from) list.push({ from, until: date($(cells[3]).text()) })
    })
    if (rows.length < 15) break
  }
  return list
}

const all = process.argv.includes("--all")
const today = getTurkeyDateKey(new Date())
const tables = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../data/superlig/tables.json"), "utf8")) as Array<{
  season: number
  rows: Array<{ club: string }>
}>
const leagueClubs = new Map(tables.map((table) => [table.season, new Set(table.rows.map((row) => Number(row.club)))]))

async function main() {
  const schedule = readSchedule<KariyerPuzzle>("kariyer")
  if (!schedule) throw new Error("missing kariyer schedule")
  let updated = 0
  for (const [dateKey, entry] of Object.entries(schedule.days).sort(([a], [b]) => a.localeCompare(b))) {
    if (dateKey < today || (entry.gaps && !all)) continue
    const rows = entry.rows
    // Only careers with a break need the transfer history.
    let gaps = kariyerGaps(rows, { moves: [], injuries: [] }, leagueClubs)
    if (gaps !== "injuries" && gaps.length === 0) {
      schedule.days[dateKey] = { ...entry, gaps }
      updated += 1
      continue
    }
    const career: Career = { moves: await moves(entry.player) }
    gaps = kariyerGaps(rows, career, leagueClubs)
    if (gaps === "injuries") {
      career.injuries = await injuries(entry.player)
      gaps = kariyerGaps(rows, career, leagueClubs)
    }
    if (gaps === "injuries") throw new Error(`kariyer ${dateKey}: injuries missing`)
    schedule.days[dateKey] = { ...entry, rows, gaps }
    updated += 1
    if (updated % 25 === 0) console.log(`[kariyer-gaps] ${updated} ${dateKey}`)
  }

  fs.writeFileSync(scheduleFile("kariyer"), `${JSON.stringify(schedule, null, 1)}\n`)
  console.log(`[kariyer-gaps] updated=${updated}`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
