import fs from "node:fs"
import path from "node:path"
import { seededRandom, shuffle } from "@/lib/games/rng"
import type { SiralaPuzzle } from "@/lib/games/types"
import { type Dataset, GAMES_FROM, clubName } from "./dataset"
import { addDays, dayNumber } from "./schedule-file"

export type { SiralaPuzzle }

const TABLES_JSON = path.join(process.env.SUPERLIG_DIR ?? path.resolve(__dirname, "../../data/superlig"), "tables.json")

export const SIRALA_LAST_SEASON = 2025
// 2011/12 ended with play-off groups; tables.json has the table before them.
export const SIRALA_SKIP_SEASONS = [2011]
export const SIRALA_CLUBS = 5
export const SIRALA_MIN_GAP = 3
export const SIRALA_SEASON_GAP_DAYS = 20
export const SIRALA_MAX_SHARED = 3
const SIRALA_DECK_TRIES = 10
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

function shared(a: SiralaPuzzle, b: SiralaPuzzle): number {
  return a.clubs.filter((club) => b.clubs.some((other) => other.id === club.id)).length
}

// Up to `length` days (3 * cap to 3 * cap + 2) for one season, each club on at most `cap` of them, so at most
// a third. A big four club goes over only when nothing else fits, and never past half of 3 * cap. Five clubs
// are never used together twice, a day shares at most three clubs with an earlier day of the season, and
// clubs shown least often for the season go first.
function buildDeck(
  pool: SiralaPuzzle[],
  history: SiralaPuzzle[],
  used: Set<string>,
  cap: number,
  length: number,
  random: () => number
): SiralaPuzzle[] {
  const deck: SiralaPuzzle[] = []
  const counts = new Map<number, number>()
  const shown = new Map<number, number>()
  for (const entry of history) for (const club of entry.clubs) shown.set(club.id, (shown.get(club.id) ?? 0) + 1)
  let open = pool.filter(
    (candidate) => !used.has(clubsKey(candidate)) && history.every((entry) => shared(entry, candidate) <= SIRALA_MAX_SHARED)
  )
  const fits = (candidate: SiralaPuzzle, bigCap: number) =>
    candidate.clubs.every((club) => (counts.get(club.id) ?? 0) < (BIG_FOUR.includes(club.id) ? bigCap : cap))
  const seen = (candidate: SiralaPuzzle) => candidate.clubs.reduce((sum, club) => sum + (shown.get(club.id) ?? 0), 0)
  while (deck.length < length) {
    const under = open.filter((candidate) => fits(candidate, cap))
    const options = under.length > 0 ? under : open.filter((candidate) => fits(candidate, Math.floor((3 * cap) / 2)))
    if (options.length === 0) break
    const least = Math.min(...options.map(seen))
    const best = options.filter((candidate) => seen(candidate) === least)
    const pick = best[Math.floor(random() * best.length)]
    deck.push(pick)
    for (const club of pick.clubs) {
      counts.set(club.id, (counts.get(club.id) ?? 0) + 1)
      shown.set(club.id, (shown.get(club.id) ?? 0) + 1)
    }
    open = open.filter((candidate) => candidate !== pick && shared(candidate, pick) <= SIRALA_MAX_SHARED)
  }
  return deck
}

// Puzzles for every day from `first` to `until`. Each season gets a number of days N it can fill with every
// club on at most N/3 of them (a big four club on at most N/2 when needed), as evenly as possible; a season
// that can't fill its share leaves the days to the others. Each day goes to the season with the most days
// left that was not used in the last 20 days.
export function planSirala(
  candidates: SiralaPuzzle[],
  days: Record<string, SiralaPuzzle>,
  first: string,
  until: string
): Record<string, SiralaPuzzle> {
  const random = seededRandom(`sirala:${first}`)
  const total = dayNumber(first, until)
  const most = Math.ceil(total / (SIRALA_SEASON_GAP_DAYS + 1))
  const earlier = Object.values(days)
  const used = new Set(earlier.map(clubsKey))
  const seasons = [...new Set(candidates.map((candidate) => candidate.season))].sort((a, b) => a - b)

  // decks.get(season)[cap]: the longest deck with that cap, up to 3 * cap + 2 days
  const decks = new Map<number, SiralaPuzzle[][]>()
  const lengths = new Map<number, number[]>()
  for (const season of seasons) {
    const pool = candidates.filter((candidate) => candidate.season === season)
    const history = earlier.filter((entry) => entry.season === season)
    const byCap: SiralaPuzzle[][] = [[]]
    const feasible = [0]
    for (let cap = 1; 3 * cap <= most; cap += 1) {
      // Greedy decks differ by seed; keep the longest, then the one with big four clubs least over the cap.
      const over = (deck: SiralaPuzzle[]) =>
        BIG_FOUR.reduce((sum, id) => sum + Math.max(0, deck.filter((entry) => entry.clubs.some((club) => club.id === id)).length - cap), 0)
      const deck = Array.from({ length: SIRALA_DECK_TRIES }, (_, attempt) =>
        buildDeck(pool, history, used, cap, Math.min(3 * cap + 2, most), seededRandom(`sirala:${first}:${season}:${cap}:${attempt}`))
      ).reduce((best, next) =>
        next.length > best.length || (next.length === best.length && over(next) < over(best)) ? next : best
      )
      byCap.push(deck)
      for (let length = 3 * cap; length <= deck.length; length += 1) feasible.push(length)
    }
    for (const deck of byCap) for (const entry of deck) used.add(clubsKey(entry))
    decks.set(season, byCap)
    lengths.set(season, feasible)
  }

  // The smallest even target whose feasible lengths cover the window, trimmed back to exactly `total`.
  const fit = (season: number, target: number) => Math.max(...lengths.get(season)!.filter((length) => length <= target))
  const sum = (target: number) => seasons.reduce((count, season) => count + fit(season, target), 0)
  let target = 0
  while (sum(target) < total) {
    target += 1
    if (target > most) throw new Error(`sirala: not enough puzzles for ${first} .. ${until}`)
  }
  const plan = new Map(seasons.map((season) => [season, fit(season, target)]))
  for (let excess = sum(target) - total; excess > 0; excess -= 1) {
    const options = seasons.filter((season) => lengths.get(season)!.includes(plan.get(season)! - 1))
    if (options.length === 0) throw new Error(`sirala: cannot split ${total} days between seasons`)
    const top = Math.max(...options.map((season) => plan.get(season)!))
    const season = shuffle(
      options.filter((option) => plan.get(option) === top),
      random
    )[0]
    plan.set(season, top - 1)
  }

  const queues = new Map(
    seasons.map((season) => {
      const length = plan.get(season)!
      return [season, decks.get(season)![Math.floor(length / 3)].slice(0, length)]
    })
  )
  const last = new Map<number, string>()
  for (const [key, entry] of Object.entries(days)) if (key > (last.get(entry.season) ?? "")) last.set(entry.season, key)
  const result: Record<string, SiralaPuzzle> = {}
  for (let dateKey = first; dateKey <= until; dateKey = addDays(dateKey, 1)) {
    const from = addDays(dateKey, -SIRALA_SEASON_GAP_DAYS)
    const open = shuffle(seasons, random).filter((season) => queues.get(season)!.length > 0 && (last.get(season) ?? "") < from)
    if (open.length === 0) throw new Error(`sirala: no season for ${dateKey}`)
    const season = open.reduce((best, next) => (queues.get(next)!.length > queues.get(best)!.length ? next : best))
    result[dateKey] = queues.get(season)!.shift()!
    last.set(season, dateKey)
  }
  return result
}
