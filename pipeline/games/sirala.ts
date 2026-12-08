import fs from "node:fs"
import path from "node:path"
import { seededRandom, shuffle } from "@/lib/games/rng"
import type { SiralaPuzzle } from "@/lib/games/types"
import { type Dataset, GAMES_FROM, clubName } from "./dataset"
import { addDays } from "./schedule-file"

export type { SiralaPuzzle }

const TABLES_JSON = path.join(process.env.SUPERLIG_DIR ?? path.resolve(__dirname, "../../data/superlig"), "tables.json")

export const SIRALA_LAST_SEASON = 2025
// 2011/12 ended with play-off groups; tables.json has the table before them.
export const SIRALA_SKIP_SEASONS = [2011]
export const SIRALA_CLUBS = 5
export const SIRALA_MIN_GAP = 3
export const SIRALA_SEASON_GAP_DAYS = 20
export const SIRALA_MAX_SHARED = 3
export const BIG_FOUR = [141, 36, 114, 449]
const BIG = [...BIG_FOUR, 6890]
const KNOWN_SEASONS = 15

// [club, first season, last season, name used then]
const ERA_NAMES: Array<[number, number, number, string]> = [
  [6890, 2000, 2013, "İstanbul BB"],
  [2944, 2015, 2017, "Osmanlıspor"],
  [10483, 2007, 2007, "Gençlerbirliği OFTAŞ"],
  [19771, 2012, 2016, "Akhisar Belediyespor"],
  [39722, 2018, 2020, "BB Erzurumspor"],
]

const collator = new Intl.Collator("tr")

export type TableRow = { pos: number; club: number; p: number; pts: number }
export type SeasonTable = { season: number; rows: TableRow[] }

export function readTables(file = TABLES_JSON): SeasonTable[] {
  type RawRow = { pos: number; club: string; p: number; pts: number }
  const raw = JSON.parse(fs.readFileSync(file, "utf8")) as Array<{ season: number; rows: RawRow[] }>
  return raw.map(({ season, rows }) => ({
    season,
    rows: rows.map(({ pos, club, p, pts }) => ({ pos, club: Number(club), p, pts })),
  }))
}

function inRange(season: number): boolean {
  return season >= GAMES_FROM && season <= SIRALA_LAST_SEASON
}

// Every club played everyone twice.
function complete(rows: TableRow[]): boolean {
  return rows.every((row) => row.p === 2 * (rows.length - 1))
}

export function playableTables(tables: SeasonTable[]): Map<number, SeasonTable> {
  return new Map(
    tables
      .filter((table) => inRange(table.season) && !SIRALA_SKIP_SEASONS.includes(table.season) && complete(table.rows))
      .map((table) => [table.season, table])
  )
}

export function siralaClubName(data: Dataset, club: number, season: number): string {
  const era = ERA_NAMES.find(([id, from, to]) => id === club && from <= season && season <= to)
  return era ? era[3] : clubName(data, club)
}

export function sortByName<T extends { name: string }>(clubs: T[]): T[] {
  return [...clubs].sort((a, b) => collator.compare(a.name, b.name))
}

export function clubsKey(puzzle: SiralaPuzzle): string {
  return puzzle.clubs
    .map((club) => club.id)
    .sort((a, b) => a - b)
    .join("-")
}

// Rules the published puzzle must keep.
export function siralaFairness(data: Dataset, tables: SeasonTable[]) {
  const playable = playableTables(tables)
  return (puzzle: SiralaPuzzle): string[] => {
    const table = playable.get(puzzle.season)
    if (!table) return [`season ${puzzle.season} is not playable`]
    const problems: string[] = []
    if (puzzle.clubs.length !== SIRALA_CLUBS || new Set(puzzle.clubs.map((club) => club.id)).size !== SIRALA_CLUBS) {
      problems.push(`needs ${SIRALA_CLUBS} distinct clubs`)
    }
    for (const club of puzzle.clubs) {
      const row = table.rows.find((entry) => entry.club === club.id)
      if (!row || row.pos !== club.pos || row.pts !== club.pts) problems.push(`${club.name} does not match the table`)
      if (club.name !== siralaClubName(data, club.id, puzzle.season)) problems.push(`${club.name} has the wrong name`)
    }
    puzzle.clubs.forEach((a, index) => {
      for (const b of puzzle.clubs.slice(index + 1)) {
        if (Math.abs(a.pts - b.pts) < SIRALA_MIN_GAP) problems.push(`${a.name} and ${b.name} are within ${SIRALA_MIN_GAP - 1} points`)
      }
    })
    if (sortByName(puzzle.clubs).some((club, index) => club !== puzzle.clubs[index])) problems.push("clubs are not alphabetical")
    return problems
  }
}

// Rules for picking puzzles a fan can reason about.
export function siralaSense(tables: SeasonTable[]) {
  const seasons = new Map<number, number>()
  const points = new Map<number, { pts: number; p: number }>()
  for (const table of tables.filter((entry) => inRange(entry.season))) {
    for (const row of table.rows) {
      seasons.set(row.club, (seasons.get(row.club) ?? 0) + 1)
      const total = points.get(row.club) ?? { pts: 0, p: 0 }
      points.set(row.club, { pts: total.pts + row.pts, p: total.p + row.p })
    }
  }
  const known = (club: number) => BIG.includes(club) || (seasons.get(club) ?? 0) >= KNOWN_SEASONS
  const strength = (club: number) => {
    const total = points.get(club)
    return total ? total.pts / total.p : 0
  }
  const playable = playableTables(tables)

  return (puzzle: SiralaPuzzle): string[] => {
    const size = playable.get(puzzle.season)?.rows.length ?? 0
    const ids = puzzle.clubs.map((club) => club.id)
    const answer = [...puzzle.clubs].sort((a, b) => a.pos - b.pos)
    const hits = (order: number[]) => order.filter((id, index) => id === answer[index].id).length
    const problems: string[] = []
    const big = ids.filter((id) => BIG_FOUR.includes(id)).length
    if (big === 0) problems.push("no big four club")
    if (big < 2 && ids.filter(known).length < 3) problems.push("too few known clubs")
    if (!answer.some((club) => club.pos <= size / 2)) problems.push("nobody from the top half")
    if (!answer.some((club) => club.pos > (size + 1) / 2)) problems.push("nobody from the bottom half")
    if (answer.at(-1)!.pos - answer[0].pos < size / 2) problems.push("positions too close")
    if (hits(ids) > 1) problems.push("alphabetical order is too close")
    if (hits([...ids].sort((a, b) => strength(b) - strength(a))) > 2) problems.push("order follows club strength")
    return problems
  }
}

function* combinations<T>(items: T[], size: number, start = 0, picked: T[] = []): Generator<T[]> {
  if (picked.length === size) {
    yield picked
    return
  }
  for (let index = start; index <= items.length - (size - picked.length); index += 1) {
    yield* combinations(items, size, index + 1, [...picked, items[index]])
  }
}

export function siralaCandidates(data: Dataset, tables: SeasonTable[]): SiralaPuzzle[] {
  const fair = siralaFairness(data, tables)
  const sense = siralaSense(tables)
  const candidates: SiralaPuzzle[] = []
  for (const table of playableTables(tables).values()) {
    for (const rows of combinations(table.rows, SIRALA_CLUBS)) {
      // rows are in table order, so neighbours have the smallest gaps
      if (rows.some((row, index) => index > 0 && rows[index - 1].pts - row.pts < SIRALA_MIN_GAP)) continue
      const clubs = rows.map((row) => ({
        id: row.club,
        name: siralaClubName(data, row.club, table.season),
        pos: row.pos,
        pts: row.pts,
      }))
      const puzzle = { season: table.season, clubs: sortByName(clubs) }
      if (fair(puzzle).length === 0 && sense(puzzle).length === 0) candidates.push(puzzle)
    }
  }
  return candidates
}

// A random season not used in the last 20 days, then five clubs never used together that share at most
// three clubs with an earlier day of that season. Clubs shown least often for that season go first.
export function generateSirala(
  dateKey: string,
  candidates: SiralaPuzzle[],
  days: Record<string, SiralaPuzzle>
): SiralaPuzzle {
  const random = seededRandom(`sirala:${dateKey}`)
  const from = addDays(dateKey, -SIRALA_SEASON_GAP_DAYS)
  const earlier = Object.values(days)
  const recent = new Set(
    Object.entries(days)
      .filter(([key]) => key >= from && key < dateKey)
      .map(([, entry]) => entry.season)
  )
  const used = new Set(earlier.map(clubsKey))
  const shown = new Map<string, number>()
  for (const entry of earlier) {
    for (const club of entry.clubs) shown.set(`${entry.season}:${club.id}`, (shown.get(`${entry.season}:${club.id}`) ?? 0) + 1)
  }
  const fresh = (candidate: SiralaPuzzle) =>
    !used.has(clubsKey(candidate)) &&
    earlier.every(
      (entry) =>
        entry.season !== candidate.season ||
        candidate.clubs.filter((club) => entry.clubs.some((other) => other.id === club.id)).length <= SIRALA_MAX_SHARED
    )
  const seen = (candidate: SiralaPuzzle) =>
    candidate.clubs.reduce((sum, club) => sum + (shown.get(`${candidate.season}:${club.id}`) ?? 0), 0)
  const seasons = [...new Set(candidates.map((candidate) => candidate.season))].filter((season) => !recent.has(season))
  for (const season of shuffle(seasons, random)) {
    const pool = candidates.filter((candidate) => candidate.season === season && fresh(candidate))
    if (pool.length === 0) continue
    const least = Math.min(...pool.map(seen))
    const best = pool.filter((candidate) => seen(candidate) === least)
    return best[Math.floor(random() * best.length)]
  }
  throw new Error(`sirala: no candidates for ${dateKey}`)
}
