// Adds İlk10 drafts from data/ilk10-sources (referees, coach histories, summer transfers).
// Usage: npx tsx pipeline/ilk10/scraped.ts

import fs from "node:fs"
import path from "node:path"
import { getTurkeyDateKey } from "@/lib/date"
import { currentSeason, seasonLabel } from "../games/dataset"
import { type Draft, type Ranked, appendDrafts, draft, fmt, listOfTen, topTen } from "./common"

const ROOT = path.resolve(__dirname, "../..")
const read = <T>(file: string): T => JSON.parse(fs.readFileSync(path.join(ROOT, file), "utf8")) as T

type Referee = { referee: number; name: string; season: number; matches: number; yellow: number; secondYellow: number; red: number; penalties: number }
type Coach = { coach: number; name: string; club: number; from: string | null; to: string | null; matches: number }
type Transfer = { season: number; direction: "in" | "out"; club: number; player: number; name: string; other: number; otherName: string; fee: number | null }

const referees = read<Referee[]>("data/ilk10-sources/referees.json")
const coaches = read<Coach[]>("data/ilk10-sources/coaches.json")
const transfers = read<Transfer[]>("data/ilk10-sources/transfers.json")
const tables = read<Array<{ season: number; rows: Array<{ club: string; p: number }> }>>("data/superlig/tables.json")
const clubs = read<Record<string, { name: string }>>("data/superlig/clubs.json")

const today = getTurkeyDateKey(new Date())
const current = currentSeason(today)
const lastComplete = current - 1
const clubOf = (club: number) => clubs[club]?.name ?? String(club)
const leagueClubs = new Map(tables.map((table) => [table.season, new Set(table.rows.map((row) => Number(row.club)))]))
const matches = new Map(tables.map((table) => [table.season, table.rows.reduce((total, row) => total + row.p, 0) / 2]))

const drafts: Array<Draft | null> = []
const add = (entry: Draft | null) => drafts.push(entry)

// ---- referees ----

{
  let from = lastComplete
  for (let season = lastComplete; season >= 1990; season -= 1) {
    const total = referees.filter((row) => row.season === season).reduce((sum, row) => sum + row.matches, 0)
    if (total < 0.9 * (matches.get(season) ?? Infinity)) break
    from = season
  }
  const rows = referees.filter((row) => row.season >= from && row.season <= lastComplete)
  const r = `${seasonLabel(from)}–${seasonLabel(lastComplete)}`
  const src = { label: `Transfermarkt Süper Lig hakemleri ${seasonLabel(from)}+`, url: "https://www.transfermarkt.com/super-lig/schiedsrichter/wettbewerb/TR1" }
  const totals = new Map<number, { name: string; matches: number; yellow: number; red: number; penalties: number }>()
  for (const row of rows) {
    const entry = totals.get(row.referee) ?? { name: row.name, matches: 0, yellow: 0, red: 0, penalties: 0 }
    entry.matches += row.matches
    entry.yellow += row.yellow
    entry.red += row.red + row.secondYellow
    entry.penalties += row.penalties
    totals.set(row.referee, entry)
  }
  const ranked = (value: (entry: { matches: number; yellow: number; red: number; penalties: number }) => number, unit: string): Ranked[] =>
    [...totals].map(([id, entry]) => ({ id, name: entry.name, value: value(entry), score: `${fmt(value(entry))} ${unit}` }))
  add(draft("referee-totals", "tm-ref-matches", `Süper Lig'de en çok maç yöneten hakemler (${r})`, "referee", "all-time", src, topTen(ranked((e) => e.matches, "maç"), "referee")))
  add(draft("referee-totals", "tm-ref-yellow", `Süper Lig'de en çok sarı kart gösteren hakemler (${r})`, "referee", "all-time", src, topTen(ranked((e) => e.yellow, "sarı"), "referee")))
  add(draft("referee-totals", "tm-ref-red", `Süper Lig'de en çok kırmızı kart gösteren hakemler (${r})`, "referee", "all-time", src, topTen(ranked((e) => e.red, "kırmızı"), "referee")))
  add(draft("referee-totals", "tm-ref-penalties", `Süper Lig'de en çok penaltı veren hakemler (${r})`, "referee", "all-time", src, topTen(ranked((e) => e.penalties, "penaltı"), "referee")))
  const perMatch = [...totals]
    .filter(([, entry]) => entry.matches >= 100)
    .map(([id, entry]) => {
      const value = Math.round((100 * (entry.yellow + entry.red)) / entry.matches) / 100
      return { id, name: entry.name, value, score: `${value.toLocaleString("tr-TR")} kart/maç · ${entry.matches} maç` }
    })
  add(draft("referee-rate", "tm-ref-cards-per-match", `Süper Lig'de maç başına en çok kart gösteren hakemler (en az 100 maç, ${r})`, "referee", "all-time", src, topTen(perMatch, "referee")))
}

// ---- coaches ----

{
  const src = { label: `Transfermarkt teknik direktör geçmişi (${today})`, url: "https://www.transfermarkt.com/super-lig/startseite/wettbewerb/TR1" }
  const end = (row: Coach) => row.to ?? today
  const first = Math.min(...tables.map((table) => table.season))
  const inLeague = (row: Coach) => {
    if (!row.from) return false
    for (let season = first; season <= current; season += 1) {
      if (!leagueClubs.get(season)?.has(row.club)) continue
      if (row.from <= `${season + 1}-06-30` && end(row) >= `${season}-07-01`) return true
    }
    return false
  }

  const clubSets = new Map<number, { name: string; clubs: Set<number> }>()
  for (const row of coaches) {
    if (row.matches < 5 || !inLeague(row)) continue
    const entry = clubSets.get(row.coach) ?? { name: row.name, clubs: new Set<number>() }
    entry.clubs.add(row.club)
    clubSets.set(row.coach, entry)
  }
  const ranked: Ranked[] = [...clubSets].map(([id, entry]) => ({ id, name: entry.name, value: entry.clubs.size, score: `${entry.clubs.size} kulüp` }))
  add(draft("coach-clubs", "tm-coach-most-clubs", `Süper Lig'de en çok kulüp çalıştıran teknik direktörler (${seasonLabel(first)}'dan bu yana)`, "coach", "all-time", src, topTen(ranked, "coach")))

  const existingLast10 = new Set([141, 36, 114, 449, 6890])
  for (const club of leagueClubs.get(current) ?? []) {
    if (existingLast10.has(club)) continue
    const seen = new Set<number>()
    const ordered: Ranked[] = []
    for (const row of coaches.filter((entry) => entry.club === club && entry.from).sort((a, b) => (b.from ?? "").localeCompare(a.from ?? ""))) {
      if (seen.has(row.coach)) continue
      seen.add(row.coach)
      ordered.push({ id: row.coach, name: row.name, value: 0, score: `${row.from?.slice(0, 4)}–${row.to?.slice(0, 4) ?? ""}` })
    }
    add(draft("club-last-coaches", `tm-coach-last10-${club}`, `Son 10 ${clubOf(club)} teknik direktörü (${today.slice(0, 4)})`, "coach", "season-stats", src, listOfTen(ordered, "coach")))
  }

  for (const club of new Set(coaches.map((row) => row.club))) {
    const days = new Map<number, { name: string; days: number }>()
    for (const row of coaches.filter((entry) => entry.club === club && entry.from)) {
      const span = Math.round((Date.parse(end(row)) - Date.parse(row.from!)) / 86_400_000)
      const entry = days.get(row.coach) ?? { name: row.name, days: 0 }
      entry.days += span
      days.set(row.coach, entry)
    }
    if (days.size < 25) continue
    const ranked: Ranked[] = [...days].map(([id, entry]) => ({ id, name: entry.name, value: entry.days, score: `${fmt(entry.days)} gün` }))
    add(draft("club-coach-tenure", `tm-coach-tenure-${club}`, `${clubOf(club)}: en uzun süre görev yapan teknik direktörler`, "coach", "all-time", src, topTen(ranked, "coach")))
  }
}

// ---- summer transfers ----

{
  const url = "https://www.transfermarkt.com/super-lig/transfers/wettbewerb/TR1"
  const money = (fee: number) => `${(fee / 1e6).toLocaleString("tr-TR", { maximumFractionDigits: 2 })} milyon €`
  const best = (rows: Transfer[], label: (row: Transfer) => string): Ranked[] => {
    const byPlayer = new Map<number, Transfer>()
    for (const row of rows) {
      if (!row.fee) continue
      const current = byPlayer.get(row.player)
      if (!current || row.fee > (current.fee ?? 0)) byPlayer.set(row.player, row)
    }
    return [...byPlayer.values()].map((row) => ({ id: row.player, name: row.name, value: row.fee ?? 0, score: label(row) }))
  }
  const abroad = (row: Transfer) => row.other !== 0 && !leagueClubs.get(row.season + 1)?.has(row.other) && !leagueClubs.get(row.season)?.has(row.other)
  const existingSummers = new Set([2021, 2025])
  const seasons = [...new Set(transfers.map((row) => row.season))].sort((a, b) => a - b)
  for (const season of seasons) {
    const src = { label: `Transfermarkt Süper Lig ${season} yaz transferleri`, url: `${url}/saison_id/${season}/s_w/s` }
    const rows = transfers.filter((row) => row.season === season)
    if (!existingSummers.has(season)) {
      add(draft("summer-arrivals", `tm-transfers-in-${season}`, `${season} Yazı En Pahalı Transferleri (Süper Lig'e Gelenler)`, "player", "season-stats", src, topTen(best(rows.filter((row) => row.direction === "in"), (row) => `${money(row.fee ?? 0)} · ${clubOf(row.club)}`), "player", { min: 1_000_000 })))
    }
    add(draft("summer-departures", `tm-transfers-out-${season}`, `${season} Yazı Süper Lig'den Yurt Dışına En Pahalı Satışlar`, "player", "season-stats", src, topTen(best(rows.filter((row) => row.direction === "out" && abroad(row)), (row) => `${money(row.fee ?? 0)} · ${clubOf(row.club)} → ${row.otherName}`), "player", { min: 1_000_000 })))
  }

  const BIG3 = new Set([141, 36, 114])
  const r = `${seasons[0]}–${seasons.at(-1)}`
  const src = { label: `Transfermarkt Süper Lig yaz transferleri ${r}`, url }
  const anatolianIn = transfers.filter((row) => row.direction === "in" && !BIG3.has(row.club))
  const anatolianOut = transfers.filter((row) => row.direction === "out" && !BIG3.has(row.club))
  add(draft("club-group-transfers", "tm-transfers-in-outside-big3", `Üç büyükler dışındaki Süper Lig kulüplerinin en pahalı transferleri (${r} yazları)`, "player", "all-time", src, topTen(best(anatolianIn, (row) => `${money(row.fee ?? 0)} · ${clubOf(row.club)} ${row.season}`), "player")))
  add(draft("club-group-transfers", "tm-transfers-out-outside-big3", `Üç büyükler dışındaki Süper Lig kulüplerinin en pahalı satışları (${r} yazları)`, "player", "all-time", src, topTen(best(anatolianOut, (row) => `${money(row.fee ?? 0)} · ${clubOf(row.club)} → ${row.otherName} ${row.season}`), "player")))
  const trabzon = (direction: "in" | "out") => transfers.filter((row) => row.direction === direction && row.club === 449)
  add(draft("club-transfers", "tm-transfers-in-449", `Trabzonspor'un en pahalı transferleri (${r} yazları)`, "player", "all-time", src, topTen(best(trabzon("in"), (row) => `${money(row.fee ?? 0)} · ${row.season}`), "player")))
  add(draft("club-transfers", "tm-transfers-out-449", `Trabzonspor'un en pahalı satışları (${r} yazları)`, "player", "all-time", src, topTen(best(trabzon("out"), (row) => `${money(row.fee ?? 0)} → ${row.otherName} ${row.season}`), "player")))
}

appendDrafts(drafts, "ilk10-scraped")
