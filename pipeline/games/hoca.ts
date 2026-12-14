import fs from "node:fs"
import path from "node:path"
import { bothClubNames } from "@/lib/games/club-names"
import { HOCA_KITS } from "@/lib/games/hoca"
import { foldName, searchKey } from "@/lib/games/normalize"
import { seededRandom } from "@/lib/games/rng"
import type { ClubRef, HocaEntry, HocaPuzzle, PlayerIndexRow } from "@/lib/games/types"
import { type Dataset, type Stint, clubName } from "./dataset"
import { countryLabel } from "./labels"

const ROOT = path.resolve(__dirname, "../..")
const GAMES_CSV = path.join(ROOT, "data/games.csv")
const COACHES_JSON = path.join(ROOT, "data/ilk10-sources/coaches.json")
const BIG = [141, 36, 114, 449]
const MIN_COACH_MATCHES = 10
const FIRST_DATE = "2000-07-01"
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
]

// games.csv names that don't fold to a clubs.json name: [club id, name for that era].
const CSV_CLUBS: Record<string, [number, string?]> = {
  "Altay Sk": [2375],
  "Akhisar Belediyespor": [19771, "Akhisar Belediyespor"],
  "Buyuksehir Belediye Erzurumspor": [39722, "BB Erzurumspor"],
  "Buyuksehir Belediyesi Ankaraspor": [2944],
  "Buyuksehir Belediyespor": [6890, "İstanbul BB"],
  "Istanbul Buyuksehir Belediyespor": [6890, "İstanbul BB"],
  "Genclerbirligi Oftasspor": [10483, "Gençlerbirliği OFTAŞ"],
  "Hacettepe Spor": [10483],
  "Kardemir Dc Karabukspor": [1506],
  "Osmanlispor Fk": [2944, "Osmanlıspor"],
  "Rizespor": [126],
  "Siirt Jetpa Spor": [1291],
}

export type LineupRow = {
  match: number
  team: string
  home: string
  away: string
  date: string | null
  formation: string
  lineup: string[]
  numbers: Array<number | null>
}

export type CoachRow = { coach: number; name: string; club: number; from: string; to: string | null; matches: number }

export function parseMatchLabel(label: string): { home: string; away: string; date: string | null } | null {
  const match = label.match(/^(.+) vs\. (.+) - [A-Za-z]+ ([A-Za-z]+) (\d{1,2}) - (\d{4})$/)
  if (!match) return null
  const [, home, away, monthName, day, year] = match
  const date = `${year}-${String(MONTHS.indexOf(monthName) + 1).padStart(2, "0")}-${day.padStart(2, "0")}`
  const valid = MONTHS.includes(monthName) && new Date(`${date}T00:00:00Z`).toISOString().startsWith(date)
  return { home, away, date: valid ? date : null }
}

// Seasons run August to July (2019/20 ended in July 2020).
export function matchSeason(date: string): number {
  const [year, month] = date.split("-").map(Number)
  return month >= 8 ? year : year - 1
}

export function readLineups(file = GAMES_CSV): LineupRow[] {
  const [header, ...lines] = fs.readFileSync(file, "utf8").replace(/^﻿/, "").split(/\r?\n/).filter(Boolean)
  const columns = header.split(",")
  const col = (name: string) => columns.indexOf(name)
  const rows: LineupRow[] = []
  for (const line of lines) {
    const parts = line.split(",")
    const label = parseMatchLabel(parts[col("game")])
    if (!label) continue
    rows.push({
      match: Number(parts[col("source_match_id")]),
      team: parts[col("team")],
      home: label.home,
      away: label.away,
      date: label.date,
      formation: parts[col("formation")],
      lineup: parts[col("lineup")].split(";").map((name) => name.trim()),
      numbers: (parts[col("lineup_numbers")] ?? "").split(";").map((value) => (/^\d+$/.test(value) ? Number(value) : null)),
    })
  }
  return rows
}

export function readCoaches(file = COACHES_JSON): CoachRow[] {
  return JSON.parse(fs.readFileSync(file, "utf8")) as CoachRow[]
}

export function clubResolver(data: Dataset): (csvName: string) => ClubRef | null {
  const byKey = new Map([...data.clubs].map(([id, club]) => [searchKey(club.name), id]))
  return (csvName) => {
    const [id, name] = CSV_CLUBS[csvName] ?? [byKey.get(searchKey(csvName))]
    if (id === undefined || !data.clubs.has(id)) return null
    return { id, name: name ?? clubName(data, id) }
  }
}

// The CSV surname must appear as whole consecutive words of the Transfermarkt name.
export function surnameMatches(surname: string, fullName: string): boolean {
  const want = foldName(surname).split(" ")
  const words = foldName(fullName).split(" ")
  for (let start = 0; start + want.length <= words.length; start += 1) {
    if (want.every((word, index) => words[start + index] === word)) return true
  }
  return false
}

export function squads(data: Dataset): Map<string, Stint[]> {
  const result = new Map<string, Stint[]>()
  for (const stint of data.stints) {
    const key = `${stint.club}:${stint.season}`
    result.set(key, [...(result.get(key) ?? []), stint])
  }
  return result
}

export function mapLineup(data: Dataset, squad: Stint[], lineup: string[], numbers: Array<number | null>): number[] | null {
  const players: number[] = []
  for (let index = 0; index < lineup.length; index += 1) {
    const named = squad.filter((stint) => surnameMatches(lineup[index], data.players.get(stint.player)?.name ?? ""))
    const numbered = named.filter((stint) => stint.number === numbers[index])
    const pick = numbered.length === 1 ? numbered[0] : named.length === 1 ? named[0] : null
    if (!pick || players.includes(pick.player)) return null
    players.push(pick.player)
  }
  return players
}

// Keep the schedule stable and resolve the names in shirt order when publishing each puzzle.
export function createHocaResolver(data: Dataset, rows: LineupRow[]) {
  const resolve = clubResolver(data)
  const bySquad = squads(data)
  const lineups = new Map<string, LineupRow>()
  for (const row of rows) {
    const team = resolve(row.team)
    if (team) lineups.set(`${row.match}:${team.id}`, row)
  }

  return (entry: HocaEntry): HocaPuzzle => {
    const key = `${entry.match}:${entry.team.id}`
    const row = lineups.get(key)
    if (!row || row.date !== entry.date || row.formation !== entry.formation || row.lineup.length !== 11) {
      throw new Error(`hoca ${key}: missing or changed lineup`)
    }
    const squad = bySquad.get(`${entry.team.id}:${entry.season}`) ?? []
    const ids = mapLineup(data, squad, row.lineup, row.numbers)
    if (!ids) throw new Error(`hoca ${key}: cannot resolve starters`)
    const players = entry.players.map((slot, index) => {
      const player = data.players.get(ids[index])
      if (
        !player?.name.trim() ||
        !player.nat[0] ||
        countryLabel(player.nat[0]) !== slot.country ||
        row.numbers[index] !== slot.number
      ) {
        throw new Error(`hoca ${key}: player mismatch for shirt ${slot.number}`)
      }
      return { ...slot, name: player.name }
    })
    return { ...entry, players }
  }
}

// Rows for the club whose spell covers the date, latest start first.
export function coachesAt(coaches: CoachRow[], club: number, date: string, today: string): CoachRow[] {
  return coaches
    .filter((row) => row.club === club && row.from && row.from <= date && date <= (row.to ?? today))
    .sort((a, b) => b.from.localeCompare(a.from))
}

export type HocaStats = { rows: number; mapped: number; valid: number }

export function hocaCandidates(
  data: Dataset,
  coaches: CoachRow[],
  rows: LineupRow[],
  today: string
): { candidates: HocaEntry[]; stats: HocaStats } {
  const resolve = clubResolver(data)
  const bySquad = squads(data)
  const candidates: HocaEntry[] = []
  let mapped = 0
  for (const row of rows) {
    if (!row.date || row.lineup.length !== 11 || row.numbers.length !== 11) continue
    if (row.team !== row.home && row.team !== row.away) continue
    const team = resolve(row.team)
    const opponent = resolve(row.team === row.home ? row.away : row.home)
    if (!team || !opponent || team.id === opponent.id) continue
    const season = matchSeason(row.date)
    const players = mapLineup(data, bySquad.get(`${team.id}:${season}`) ?? [], row.lineup, row.numbers)
    const countries = players?.map((player) => data.players.get(player)?.nat[0])
    if (!countries || countries.some((country) => !country)) continue
    mapped += 1

    const coach = coachesAt(coaches, team.id, row.date, today)
    if (coach.length !== 1 || coach[0].matches < MIN_COACH_MATCHES) continue
    if (row.numbers.some((number) => number === null) || !HOCA_KITS[team.id]) continue
    candidates.push({
      match: row.match,
      team,
      opponent,
      home: row.team === row.home,
      date: row.date,
      season,
      formation: row.formation,
      players: row.numbers.map((number, index) => ({ number: number as number, country: countryLabel(countries[index]!) })),
      coach: { id: coach[0].coach, name: coach[0].name },
    })
  }
  return { candidates, stats: { rows: rows.length, mapped, valid: candidates.length } }
}

// Half of the days go to the big clubs; a match is never used twice.
export function generateHoca(dateKey: string, candidates: HocaEntry[], used: Set<number>): HocaEntry {
  const random = seededRandom(`hoca:${dateKey}`)
  const open = candidates.filter((candidate) => !used.has(candidate.match))
  const big = open.filter((candidate) => BIG.includes(candidate.team.id))
  const rest = open.filter((candidate) => !BIG.includes(candidate.team.id))
  const pool = (random() < 0.5 && big.length > 0) || rest.length === 0 ? big : rest
  if (pool.length === 0) throw new Error(`hoca: no candidates for ${dateKey}`)
  return pool[Math.floor(random() * pool.length)]
}

// Clubs with a Süper Lig season in the dataset.
function leagueClubs(data: Dataset): Set<number> {
  return new Set(data.stints.map((stint) => stint.club))
}

export function teamIndex(data: Dataset): PlayerIndexRow[] {
  const clubs = leagueClubs(data)
  const rows: PlayerIndexRow[] = [...clubs].map((id) => [id, bothClubNames(id, clubName(data, id)), ""])
  for (const [id, name] of Object.values(CSV_CLUBS)) {
    if (name && clubs.has(id) && !rows.some((row) => row[1] === name)) rows.push([id, name, clubName(data, id)])
  }
  return rows.sort((a, b) => a[1].localeCompare(b[1], "tr"))
}

export function coachIndex(data: Dataset, coaches: CoachRow[], today: string): PlayerIndexRow[] {
  const clubs = leagueClubs(data)
  const spells = new Map<number, CoachRow[]>()
  for (const row of coaches) {
    if (!clubs.has(row.club) || !row.from || (row.to ?? today) < FIRST_DATE) continue
    spells.set(row.coach, [...(spells.get(row.coach) ?? []), row])
  }
  return [...spells]
    .map(([id, rows]): PlayerIndexRow => {
      const main = [...rows].sort((a, b) => b.matches - a.matches)[0]
      const first = Math.max(2000, Math.min(...rows.map((row) => Number(row.from.slice(0, 4)))))
      const last = Math.max(...rows.map((row) => Number((row.to ?? today).slice(0, 4))))
      return [id, main.name, `${clubName(data, main.club)} · ${first === last ? first : `${first}-${last}`}`]
    })
    .sort((a, b) => a[1].localeCompare(b[1], "tr"))
}
