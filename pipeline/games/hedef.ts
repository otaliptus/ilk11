import { HEDEF_FIRST_SEASON, HEDEF_LAST_SEASON, HEDEF_PICKS, HEDEF_STATS } from "@/lib/games/hedef"
import { seededRandom } from "@/lib/games/rng"
import type { HedefPlayer, HedefPuzzle, HedefStat } from "@/lib/games/types"
import { type Dataset, GAMES_FROM, clubName } from "./dataset"
import { addDays, dayNumber } from "./schedule-file"

// Galatasaray, Fenerbahçe, Beşiktaş, Trabzonspor and Başakşehir, plus clubs with HEDEF_MIN_SEASONS seasons.
export const HEDEF_BIG_CLUBS = [141, 36, 114, 449, 6890]
export const HEDEF_MIN_SEASONS = 12
// Galatasaray, Fenerbahçe, Beşiktaş and Trabzonspor: on at most HEDEF_TOP_SHARE of days.
export const HEDEF_TOP_CLUBS = [141, 36, 114, 449]
export const HEDEF_TOP_SHARE = 0.55
// Targets: multiples of 5 between these shares of the club's top three values.
export const HEDEF_TARGET_FROM = 0.35
export const HEDEF_TARGET_TO = 0.75
export const HEDEF_MIN_KNOWN = 8
export const HEDEF_MIN_COMBOS = 12
export const HEDEF_PAIR_GAP_DAYS = 14
export const HEDEF_CLUB_GAP_DAYS = 4
export const HEDEF_TARGET_GAP_DAYS = 365
// Use a modern subset to guarantee enough familiar solutions. All players can score.
export const HEDEF_KNOWN = { big: { apps: 100, goals: 25 }, other: { apps: 80, goals: 20 } }
const TOP = 10
const YEAR = 365

const collator = new Intl.Collator("tr")

export type HedefTable = {
  club: number
  stat: HedefStat
  // Every player above 0 in the recorded seasons.
  values: Map<number, number>
  // Recognisable players above 0, highest first.
  known: Array<[number, number]>
  targets: number[]
}

// fame: Süper Lig apps plus twice the goals, for every club.
export type HedefContext = { data: Dataset; tables: HedefTable[]; fame: Map<number, number> }

export function hedefKnown(club: number, apps: number, goals: number): boolean {
  const known = HEDEF_BIG_CLUBS.includes(club) ? HEDEF_KNOWN.big : HEDEF_KNOWN.other
  return apps >= known.apps || goals >= known.goals
}

// Assists only for the big clubs.
export function hedefStats(club: number): HedefStat[] {
  return HEDEF_BIG_CLUBS.includes(club) ? HEDEF_STATS : HEDEF_STATS.filter((stat) => stat !== "assists")
}

export function hedefClubs(data: Dataset): number[] {
  const seasons = new Map<number, Set<number>>()
  for (const stint of data.stints) {
    if (stint.season < GAMES_FROM || stint.season > HEDEF_LAST_SEASON) continue
    seasons.set(stint.club, (seasons.get(stint.club) ?? new Set()).add(stint.season))
  }
  const long = [...seasons].filter(([, set]) => set.size >= HEDEF_MIN_SEASONS).map(([club]) => club)
  return [...new Set([...HEDEF_BIG_CLUBS, ...long])]
}

export function hedefTotals(data: Dataset, club: number): Record<HedefStat, Map<number, number>> {
  const totals = { goals: new Map<number, number>(), apps: new Map<number, number>(), assists: new Map<number, number>() }
  for (const stint of data.stints) {
    if (stint.club !== club || stint.apps < 1 || stint.season < HEDEF_FIRST_SEASON || stint.season > HEDEF_LAST_SEASON) continue
    for (const stat of HEDEF_STATS) totals[stat].set(stint.player, (totals[stat].get(stint.player) ?? 0) + stint[stat])
  }
  for (const stat of HEDEF_STATS) {
    for (const [player, value] of totals[stat]) if (value <= 0) totals[stat].delete(player)
  }
  return totals
}

// Every set of 1 to 3 known players whose values add up to target.
export function hedefCombos(known: Array<[number, number]>, target: number, limit = Infinity): number[][] {
  const combos: number[][] = []
  const pick = (start: number, ids: number[], sum: number) => {
    for (let index = start; index < known.length && combos.length < limit; index += 1) {
      const [id, value] = known[index]
      if (sum + value === target) combos.push([...ids, id])
      else if (sum + value < target && ids.length + 1 < HEDEF_PICKS) pick(index + 1, [...ids, id], sum + value)
    }
  }
  pick(0, [], 0)
  return combos
}

export function hedefRange(known: Array<[number, number]>): [number, number] {
  const top = known.slice(0, 3).reduce((sum, [, value]) => sum + value, 0)
  return [Math.ceil((HEDEF_TARGET_FROM * top) / 5) * 5, Math.floor((HEDEF_TARGET_TO * top) / 5) * 5]
}

export function hedefProblems(table: HedefTable, target: number, published = false): string[] {
  const problems: string[] = []
  const [from, to] = hedefRange(table.known)
  if (target % 5 !== 0 || target < from || target > to) problems.push(`target ${target} is outside ${from}-${to}`)
  const known = table.known.filter(([, value]) => value >= target / 6).length
  if (known < HEDEF_MIN_KNOWN) problems.push(`${known} known players with ${target / 6}+`)
  // New targets need twelve familiar solutions. When totals move, keep a published
  // target if it still has a familiar example and twelve playable solutions.
  let combos = hedefCombos(table.known, target, HEDEF_MIN_COMBOS).length
  if (published && combos > 0 && combos < HEDEF_MIN_COMBOS) combos = hedefCombos([...table.values], target, HEDEF_MIN_COMBOS).length
  if (combos < HEDEF_MIN_COMBOS) problems.push(`${combos} exact combinations`)
  return problems
}

// Select targets from the same modern players as the frozen schedule. Score picks over the entire history.
export function hedefContext(data: Dataset, everyone: Dataset): HedefContext {
  const tables: HedefTable[] = []
  for (const club of hedefClubs(data)) {
    const earlier = new Set(
      everyone.stints.filter((stint) => stint.club === club && stint.season < GAMES_FROM).map((stint) => stint.player)
    )
    const totals = hedefTotals(everyone, club)
    const known = (player: number) =>
      !earlier.has(player) && hedefKnown(club, totals.apps.get(player) ?? 0, totals.goals.get(player) ?? 0)
    for (const stat of hedefStats(club)) {
      const table: HedefTable = {
        club,
        stat,
        values: totals[stat],
        known: [...totals[stat]].filter(([player]) => known(player)).sort((a, b) => b[1] - a[1] || a[0] - b[0]),
        targets: [],
      }
      const [from, to] = hedefRange(table.known)
      for (let target = from; target <= to; target += 5) {
        if (hedefProblems(table, target).length === 0) table.targets.push(target)
      }
      if (table.targets.length > 0) tables.push(table)
    }
  }
  const fame = new Map<number, number>()
  for (const stint of data.stints) {
    if (stint.season > HEDEF_LAST_SEASON) continue
    fame.set(stint.player, (fame.get(stint.player) ?? 0) + stint.apps + 2 * stint.goals)
  }
  return { data, tables, fame }
}

function player(context: HedefContext, table: HedefTable, id: number): HedefPlayer {
  return { id, name: context.data.players.get(id)?.name ?? String(id), value: table.values.get(id) ?? 0 }
}

export function hedefTop(context: HedefContext, table: HedefTable): HedefPlayer[] {
  return [...table.values.keys()]
    .map((id) => player(context, table, id))
    .sort((a, b) => b.value - a.value || collator.compare(a.name, b.name))
    .slice(0, TOP)
}

// Combinations where every player brings a sixth of the target first, then the one whose least famous player is
// the most famous.
function bestCombo(context: HedefContext, table: HedefTable, target: number, combos: number[][]): number[] {
  const score = (combo: number[]) => {
    const fame = combo.map((id) => context.fame.get(id) ?? 0)
    const even = combo.every((id) => (table.values.get(id) ?? 0) >= target / 6)
    return (even ? 1e12 : 0) + Math.min(...fame) * 100_000 + fame.reduce((sum, value) => sum + value, 0)
  }
  return combos.reduce((best, combo) => (score(combo) > score(best) ? combo : best))
}

function scores(context: HedefContext, table: HedefTable) {
  return { values: Object.fromEntries(table.values), top: hedefTop(context, table) }
}

// Keep the target. An active player's new totals can invalidate the scheduled example.
export function hedefFresh(context: HedefContext, puzzle: HedefPuzzle): HedefPuzzle {
  const table = context.tables.find((entry) => entry.club === puzzle.club.id && entry.stat === puzzle.stat)
  if (!table) throw new Error(`Unknown Hedef table for ${puzzle.club.name} ${puzzle.stat}`)
  if (puzzle.combo.some(({ id, value }) => table.values.get(id) !== value)) {
    return hedefPuzzle(context, table, puzzle.target)
  }
  return { ...puzzle, ...scores(context, table) }
}

export function hedefPuzzle(context: HedefContext, table: HedefTable, target: number): HedefPuzzle {
  const combos = hedefCombos(table.known, target)
  if (!combos.length) throw new Error(`No exact solution for ${table.club} ${table.stat} ${target}`)
  return {
    club: { id: table.club, name: clubName(context.data, table.club) },
    stat: table.stat,
    target,
    ...scores(context, table),
    combo: bestCombo(context, table, target, combos).map((id) => player(context, table, id)),
  }
}

// Rules the published puzzle must keep, checked against the data.
export function hedefCheck(context: HedefContext, puzzle: HedefPuzzle): string[] {
  const table = context.tables.find((entry) => entry.club === puzzle.club.id && entry.stat === puzzle.stat)
  if (!table) return [`${puzzle.club.id} ${puzzle.stat} has no valid targets`]
  const problems = hedefProblems(table, puzzle.target, true)
  const name = clubName(context.data, table.club)
  if (puzzle.club.name !== name) problems.push(`club name ${puzzle.club.name} is not ${name}`)
  if (JSON.stringify(puzzle.values) !== JSON.stringify(Object.fromEntries(table.values))) problems.push("values do not match the data")
  if (JSON.stringify(puzzle.top) !== JSON.stringify(hedefTop(context, table))) problems.push("top 10 does not match the data")
  const ids = puzzle.combo.map((entry) => entry.id)
  const known = new Map(table.known)
  if (ids.length < 1 || ids.length > HEDEF_PICKS || new Set(ids).size !== ids.length) problems.push("combo needs 1-3 players")
  if (puzzle.combo.some((entry) => known.get(entry.id) !== entry.value)) problems.push("combo has a player who is not known")
  if (puzzle.combo.reduce((sum, entry) => sum + entry.value, 0) !== puzzle.target) problems.push("combo misses the target")
  return problems
}

function pairKey(puzzle: { club: number; stat: HedefStat }): string {
  return `${puzzle.club}:${puzzle.stat}`
}

// Each club-stat pair spreads its targets over a year, at most once per HEDEF_PAIR_GAP_DAYS + 1 days, and a target
// comes back after HEDEF_TARGET_GAP_DAYS. A big club pair goes first once its turn comes; otherwise the pair
// furthest behind its pace.
export function generateHedef(
  context: HedefContext,
  dateKey: string,
  start: string,
  previous: Record<string, HedefPuzzle>
): HedefPuzzle {
  const random = seededRandom(`hedef:${dateKey}`)
  const earlier = Object.entries(previous)
    .filter(([key]) => key < dateKey)
    .map(([key, puzzle]) => ({ key, club: puzzle.club.id, stat: puzzle.stat, target: puzzle.target }))
  const since = (days: number) => earlier.filter((entry) => entry.key >= addDays(dateKey, -days))
  const recentPairs = new Set(since(HEDEF_PAIR_GAP_DAYS).map(pairKey))
  const recentClubs = new Set(since(HEDEF_CLUB_GAP_DAYS).map((entry) => entry.club))
  const used = new Set(since(HEDEF_TARGET_GAP_DAYS).map((entry) => `${pairKey(entry)}:${entry.target}`))
  const topDays = earlier.filter((entry) => HEDEF_TOP_CLUBS.includes(entry.club)).length
  const topOpen = topDays + 1 <= HEDEF_TOP_SHARE * (earlier.length + 1)
  const day = dayNumber(start, dateKey)

  const options = context.tables
    .filter((table) => !recentPairs.has(pairKey(table)) && !recentClubs.has(table.club))
    .filter((table) => topOpen || !HEDEF_TOP_CLUBS.includes(table.club))
    .map((table) => {
      const interval = Math.max(HEDEF_PAIR_GAP_DAYS + 1, YEAR / table.targets.length)
      const offset = seededRandom(`hedef:${pairKey(table)}`)() * interval
      const uses = earlier.filter((entry) => pairKey(entry) === pairKey(table)).length
      const due = offset + uses * interval
      const big = HEDEF_BIG_CLUBS.includes(table.club)
      return {
        table,
        due,
        rank: big && due <= day ? 0 : big ? 2 : 1,
        left: table.targets.filter((target) => !used.has(`${pairKey(table)}:${target}`)),
      }
    })
    .filter((option) => option.left.length > 0)
    .sort((a, b) => a.rank - b.rank || a.due - b.due)
  if (options.length === 0) throw new Error(`hedef: no puzzle for ${dateKey}`)
  const { table, left } = options[0]
  return hedefPuzzle(context, table, left[Math.floor(random() * left.length)])
}
