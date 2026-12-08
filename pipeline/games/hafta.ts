import fs from "node:fs"
import path from "node:path"
import { eraClubName } from "@/lib/games/club-names"
import { haftaKey } from "@/lib/games/hafta"
import { seededRandom, shuffle } from "@/lib/games/rng"
import type { HaftaMatch, HaftaPuzzle } from "@/lib/games/types"
import { GAMES_FROM } from "./dataset"
import { addDays, dayNumber } from "./schedule-file"
import { readTables } from "./sirala"

const DIR = process.env.SUPERLIG_DIR ?? path.resolve(__dirname, "../../data/superlig")

export type Fixture = { season: number; round: number; date: string; home: number; away: number; hg: number; ag: number; match: number }

export const HAFTA_LAST_SEASON = 2025
// Galatasaray, Fenerbahçe, Beşiktaş, Trabzonspor; Başakşehir from 2014/15.
export const HAFTA_BIG = [141, 36, 114, 449]
const BASAKSEHIR = 6890
const BASAKSEHIR_FROM = 2014
export const HAFTA_LATE_ROUNDS = 6
// A race: 1st and 2nd, or the last safe club and the first one in the drop zone, within this many points.
export const HAFTA_RACE_POINTS = 3
export const HAFTA_MAX_SPAN_DAYS = 4
export const HAFTA_SEASON_GAP_DAYS = 10
// Shorter gaps, in order, when no round fits a day.
export const HAFTA_FALLBACK_GAPS = [7, 5]
// A round comes back only after this many days.
export const HAFTA_REUSE_DAYS = 365
// 2022/23: Gaziantep FK and Hatayspor withdrew after the earthquake; their later matches were forfeits.
const WITHDRAWN: Array<[number, number, string]> = [
  [2022, 2832, "2023-02-06"],
  [2022, 7775, "2023-02-06"],
]

export function readFixtures(file = path.join(DIR, "fixtures.json")): Fixture[] {
  return JSON.parse(fs.readFileSync(file, "utf8")) as Fixture[]
}

export function haftaBig(club: number, season: number): boolean {
  return HAFTA_BIG.includes(club) || (club === BASAKSEHIR && season >= BASAKSEHIR_FROM)
}

export function haftaDerbies(season: number, matches: Array<{ home: number; away: number }>): number {
  return matches.filter((match) => haftaBig(match.home, season) && haftaBig(match.away, season)).length
}

function forfeit(fixture: Fixture): boolean {
  return WITHDRAWN.some(
    ([season, club, from]) => fixture.season === season && fixture.date >= from && (fixture.home === club || fixture.away === club)
  )
}

export type HaftaRow = { club: number; pts: number; gd: number; gf: number; pos: number }

// Clubs by points, goal difference, goals scored; equal records share a position.
export function haftaTable(clubs: number[], played: Fixture[]): HaftaRow[] {
  const rows = new Map(clubs.map((club) => [club, { club, pts: 0, gd: 0, gf: 0 }]))
  const add = (club: number, scored: number, conceded: number) => {
    const row = rows.get(club)!
    row.pts += scored > conceded ? 3 : scored === conceded ? 1 : 0
    row.gd += scored - conceded
    row.gf += scored
  }
  for (const fixture of played) {
    add(fixture.home, fixture.hg, fixture.ag)
    add(fixture.away, fixture.ag, fixture.hg)
  }
  const sorted = [...rows.values()].sort((a, b) => b.pts - a.pts || b.gd - a.gd || b.gf - a.gf || a.club - b.club)
  return sorted.map((row) => ({
    ...row,
    pos: sorted.findIndex((other) => other.pts === row.pts && other.gd === row.gd && other.gf === row.gf) + 1,
  }))
}

export type HaftaRound = {
  season: number
  round: number
  fixtures: Fixture[]
  // Every club of the season, going into the round.
  table: HaftaRow[]
  span: number
  derbies: number
  title: boolean
  relegation: boolean
}

export type HaftaContext = {
  rounds: HaftaRound[]
  byKey: Map<string, HaftaRound>
  candidates: HaftaRound[]
}

// Clubs that went down: in the season's table, not in the next one.
function relegatedCounts(): Map<number, number> {
  const tables = readTables()
  const clubs = new Map(tables.map((table) => [table.season, new Set(table.rows.map((row) => row.club))]))
  const counts = new Map<number, number>()
  for (const [season, set] of clubs) {
    const next = clubs.get(season + 1)
    if (next) counts.set(season, [...set].filter((club) => !next.has(club)).length)
  }
  return counts
}

export function haftaContext(fixtures = readFixtures()): HaftaContext {
  const relegated = relegatedCounts()
  const rounds: HaftaRound[] = []
  for (let season = GAMES_FROM; season <= HAFTA_LAST_SEASON; season += 1) {
    const games = fixtures.filter((fixture) => fixture.season === season)
    const clubs = [...new Set(games.flatMap((fixture) => [fixture.home, fixture.away]))]
    const total = Math.max(...games.map((fixture) => fixture.round))
    // Relegated clubs; none in 2019/20.
    const down = relegated.get(season) ?? 3
    for (let round = 1; round <= total; round += 1) {
      // Stable, so matches on the same day keep the file's order.
      const list = games.filter((fixture) => fixture.round === round).sort((a, b) => a.date.localeCompare(b.date))
      const start = list[0].date
      // Matches played before the round, whatever their round.
      const table = haftaTable(clubs, games.filter((fixture) => fixture.date < start))
      const late = round > total - HAFTA_LATE_ROUNDS
      const pts = table.map((row) => row.pts)
      const safe = clubs.length - down
      rounds.push({
        season,
        round,
        fixtures: list,
        table,
        span: dayNumber(start, list.at(-1)!.date) - 1,
        derbies: haftaDerbies(season, list),
        title: late && pts[0] - pts[1] <= HAFTA_RACE_POINTS,
        relegation: late && down > 0 && pts[safe - 1] - pts[safe] <= HAFTA_RACE_POINTS,
      })
    }
  }
  const candidates = rounds.filter((entry) => haftaProblems(entry).length === 0)
  return { rounds, byKey: new Map(rounds.map((entry) => [haftaKey(entry), entry])), candidates }
}

// Why a round is not a good puzzle; empty when it is.
export function haftaProblems(entry: HaftaRound): string[] {
  const problems: string[] = []
  if (entry.season < GAMES_FROM || entry.season > HAFTA_LAST_SEASON) problems.push(`season ${entry.season} is out of range`)
  if (entry.round === 1) problems.push("round 1 has no table")
  if (entry.span > HAFTA_MAX_SPAN_DAYS) problems.push(`matches span ${entry.span} days`)
  if (entry.fixtures.some(forfeit)) problems.push("has a forfeit")
  if (entry.derbies === 0 && !entry.title && !entry.relegation) problems.push("no big match and no late race")
  return problems
}

// Two big matches 4, one big match or a title race 2, a relegation race 1.
export function haftaInterest(entry: HaftaRound): number {
  return Math.min(entry.derbies, 2) * 2 + (entry.title ? 2 : 0) + (entry.relegation ? 1 : 0)
}

export function haftaClubName(clubs: Map<number, string>, club: number, season: number): string {
  return eraClubName(club, season) ?? clubs.get(club) ?? String(club)
}

export function readClubNames(file = path.join(DIR, "clubs.json")): Map<number, string> {
  const raw = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, { name: string }>
  return new Map(Object.entries(raw).map(([id, club]) => [Number(id), club.name]))
}

export function haftaPuzzle(entry: HaftaRound, clubs: Map<number, string>): HaftaPuzzle {
  const pos = new Map(entry.table.map((row) => [row.club, row.pos]))
  const team = (club: number) => ({
    id: club,
    name: haftaClubName(clubs, club, entry.season),
    ...(entry.round > 1 ? { pos: pos.get(club)! } : {}),
  })
  const matches: HaftaMatch[] = entry.fixtures.map((fixture) => ({
    date: fixture.date,
    home: team(fixture.home),
    away: team(fixture.away),
    hg: fixture.hg,
    ag: fixture.ag,
  }))
  return { season: entry.season, round: entry.round, matches }
}

// Days from `first` to `until`. Each day of the window goes to the season shown least so far (most unused
// rounds left on a tie), so seasons get as even a share as their rounds allow. A season's share is its most
// interesting unused rounds in random order, spread over the window, never within HAFTA_SEASON_GAP_DAYS days.
// When no unused round fits a day, the gap drops to 7, then 5 days. After that the day takes a round last
// shown more than HAFTA_REUSE_DAYS days earlier, the one shown longest ago first, with the same gaps.
export function planHafta(
  context: HaftaContext,
  clubs: Map<number, string>,
  days: Record<string, HaftaPuzzle>,
  first: string,
  until: string
): Record<string, HaftaPuzzle> {
  const random = seededRandom(`hafta:${first}`)
  const earlier = Object.entries(days).filter(([key]) => key < first)
  const shown = new Map<number, number>()
  // Last day shown, by season and by round.
  const last = new Map<number, string>()
  const lastRound = new Map<string, string>()
  for (const [key, puzzle] of earlier) {
    shown.set(puzzle.season, (shown.get(puzzle.season) ?? 0) + 1)
    if (key > (last.get(puzzle.season) ?? "")) last.set(puzzle.season, key)
    if (key > (lastRound.get(haftaKey(puzzle)) ?? "")) lastRound.set(haftaKey(puzzle), key)
  }
  const pools = new Map<number, HaftaRound[]>()
  for (const entry of context.candidates) {
    if (!lastRound.has(haftaKey(entry))) pools.set(entry.season, [...(pools.get(entry.season) ?? []), entry])
  }

  const share = new Map<number, number>()
  const count = (season: number) => (shown.get(season) ?? 0) + (share.get(season) ?? 0)
  const left = (season: number) => pools.get(season)!.length - (share.get(season) ?? 0)
  for (let day = 0; day < dayNumber(first, until); day += 1) {
    const open = [...pools.keys()].filter((season) => left(season) > 0)
    if (open.length === 0) break
    const season = open.reduce((a, b) => (count(b) < count(a) || (count(b) === count(a) && left(b) > left(a)) ? b : a))
    share.set(season, (share.get(season) ?? 0) + 1)
  }

  // Sorting is stable, so rounds of equal interest stay shuffled.
  const queues = new Map(
    [...share].map(([season, size]) => {
      const ranked = shuffle(pools.get(season)!, random).sort((a, b) => haftaInterest(b) - haftaInterest(a))
      return [season, shuffle(ranked.slice(0, size), random)]
    })
  )
  const gaps = [HAFTA_SEASON_GAP_DAYS, ...HAFTA_FALLBACK_GAPS]
  const free = (season: number, dateKey: string, gap: number) => (last.get(season) ?? "") < addDays(dateKey, -gap)
  const done = (season: number) => 1 - queues.get(season)!.length / share.get(season)!
  const shownOn = (entry: HaftaRound) => lastRound.get(haftaKey(entry)) ?? ""
  // Never shown first, then shown longest ago; the most interesting first on a tie.
  const reuse = (dateKey: string): HaftaRound => {
    const before = addDays(dateKey, -HAFTA_REUSE_DAYS)
    const ranked = [...context.candidates].sort(
      (a, b) => shownOn(a).localeCompare(shownOn(b)) || haftaInterest(b) - haftaInterest(a)
    )
    for (const gap of gaps) {
      const pick = ranked.find((entry) => shownOn(entry) < before && free(entry.season, dateKey, gap))
      if (pick) return pick
    }
    return ranked[0]
  }

  // Each day goes to the open season with the smallest part of its share used.
  const result: Record<string, HaftaPuzzle> = {}
  for (let dateKey = first; dateKey <= until; dateKey = addDays(dateKey, 1)) {
    const order = shuffle([...queues.keys()], random).filter((season) => queues.get(season)!.length > 0)
    const gap = gaps.find((value) => order.some((season) => free(season, dateKey, value)))
    let entry: HaftaRound
    if (gap !== undefined) {
      const open = order.filter((season) => free(season, dateKey, gap))
      entry = queues.get(open.reduce((best, next) => (done(next) < done(best) ? next : best)))!.shift()!
    } else {
      entry = reuse(dateKey)
      const queue = queues.get(entry.season)
      if (queue?.includes(entry)) queue.splice(queue.indexOf(entry), 1)
    }
    result[dateKey] = haftaPuzzle(entry, clubs)
    last.set(entry.season, dateKey)
    lastRound.set(haftaKey(entry), dateKey)
  }
  return result
}

// Problems with a day's puzzle; empty when valid.
export function haftaCheck(context: HaftaContext, clubs: Map<number, string>, puzzle: HaftaPuzzle): string[] {
  const entry = context.byKey.get(haftaKey(puzzle))
  if (!entry) return [`no round ${haftaKey(puzzle)}`]
  const errors = haftaProblems(entry)
  if (JSON.stringify(haftaPuzzle(entry, clubs)) !== JSON.stringify(puzzle)) errors.push("does not match the fixtures")
  return errors
}
