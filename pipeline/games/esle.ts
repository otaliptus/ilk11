import { ESLE_FIRST_SEASON, ESLE_LAST_SEASON, esleAnswer } from "@/lib/games/esle"
import { seededRandom, shuffle } from "@/lib/games/rng"
import type { EslePuzzle } from "@/lib/games/types"
import { type Dataset, clubName } from "./dataset"
import { addDays } from "./schedule-file"

export const ESLE_BIG = [141, 36, 114, 449]
const PLAYERS = 5
export const ESLE_MAX_BIG = 3
// The top club leads every other club by 20+ apps.
export const ESLE_LEAD = 20
// A club he plays for after 2025/26 could add two seasons of apps before the schedule ends.
const ACTIVE_LEAD = ESLE_LEAD + 2 * 34
// Known: 150+ apps, or 100+ at a top club from the big four; 80+ at the top club. With a top club outside
// the big four also 120+ apps there, 40+ goals or 60+ apps at a big four club.
const MIN_APPS = 150
const MIN_TOP_BIG_APPS = 100
const MIN_TOP_APPS = 80
const MIN_TOP_OTHER_APPS = 120
const MIN_GOALS = 40
const MIN_BIG_APPS = 60
// Shown clubs: the big four and clubs with 15+ Süper Lig seasons since 1985/86.
const CLUB_SEASONS = 15
// A player is crossed when he has 20+ apps at another shown club.
const CROSS_APPS = 20
export const ESLE_MIN_CROSSED = 3
export const ESLE_REPEAT_DAYS = 21
// Two players are not shown together again within 120 days.
export const ESLE_TOGETHER_DAYS = 120
// Eras by the apps-weighted middle of the career.
const ERA_STARTS = [2000, 2008, 2016]
const PER_ERA = 3
const PER_GROUP = 2
const LINK_BONUS = 4
const ATTEMPTS = 2000

type Group = "GK" | "DF" | "MF" | "FW"

function group(pos: string | undefined): Group {
  if (pos === "Goalkeeper") return "GK"
  if (/Back|Sweeper|Defender/.test(pos ?? "")) return "DF"
  if (/Midfield/.test(pos ?? "")) return "MF"
  return "FW"
}

export type EsleCandidate = {
  id: number
  top: number
  // Other clubs that may be shown, with CROSS_APPS+ apps.
  crosses: number[]
  era: number
  group: Group
  fame: number
}

export type EsleContext = {
  data: Dataset
  // Süper Lig apps by player and club, 2000/01–2025/26.
  apps: Map<number, Map<number, number>>
  // Players with apps before 2000/01.
  early: Set<number>
  clubs: Set<number>
  pool: EsleCandidate[]
}

function appsByClub(data: Dataset): Map<number, Map<number, number>> {
  const apps = new Map<number, Map<number, number>>()
  for (const stint of data.stints) {
    if (stint.season < ESLE_FIRST_SEASON || stint.season > ESLE_LAST_SEASON) continue
    const clubs = apps.get(stint.player) ?? new Map<number, number>()
    clubs.set(stint.club, (clubs.get(stint.club) ?? 0) + stint.apps)
    apps.set(stint.player, clubs)
  }
  return apps
}

// The club with the most apps, if it leads every other club by ESLE_LEAD+.
export function esleTop(clubs: Map<number, number>): number | null {
  const [first, second] = [...clubs].sort((a, b) => b[1] - a[1])
  if (!first || first[1] - (second?.[1] ?? 0) < ESLE_LEAD) return null
  return first[0]
}

// everyone: the dataset with all seasons, for apps before 2000/01 and club history.
export function esleContext(data: Dataset, everyone: Dataset): EsleContext {
  const apps = appsByClub(data)
  const early = new Set(everyone.stints.filter((stint) => stint.season < ESLE_FIRST_SEASON && stint.apps > 0).map((stint) => stint.player))
  const seasons = new Map<number, Set<number>>()
  for (const stint of everyone.stints) {
    if (stint.season <= ESLE_LAST_SEASON) seasons.set(stint.club, (seasons.get(stint.club) ?? new Set<number>()).add(stint.season))
  }
  const clubs = new Set(
    [...seasons].filter(([club, set]) => ESLE_BIG.includes(club) || set.size >= CLUB_SEASONS).map(([club]) => club)
  )
  const pool: EsleCandidate[] = []
  for (const [player, byClub] of apps) {
    if (early.has(player)) continue
    const top = esleTop(byClub)
    if (top === null || !clubs.has(top)) continue
    const total = [...byClub.values()].reduce((sum, value) => sum + value, 0)
    const topApps = byClub.get(top)!
    const stints = data.byPlayer.get(player) ?? []
    const done = stints.filter((stint) => stint.season <= ESLE_LAST_SEASON)
    const goals = done.reduce((sum, stint) => sum + stint.goals, 0)
    const big = Math.max(...ESLE_BIG.map((club) => byClub.get(club) ?? 0))
    if (total < MIN_APPS && !(topApps >= MIN_TOP_BIG_APPS && ESLE_BIG.includes(top))) continue
    if (topApps < MIN_TOP_APPS) continue
    if (!ESLE_BIG.includes(top) && topApps < MIN_TOP_OTHER_APPS && goals < MIN_GOALS && big < MIN_BIG_APPS) continue
    const now = stints.filter((stint) => stint.season > ESLE_LAST_SEASON && stint.apps > 0 && stint.club !== top)
    if (now.some((stint) => topApps - (byClub.get(stint.club) ?? 0) < ACTIVE_LEAD)) continue
    const middle = done.reduce((sum, stint) => sum + stint.season * stint.apps, 0) / total
    pool.push({
      id: player,
      top,
      crosses: [...byClub].filter(([club, value]) => club !== top && clubs.has(club) && value >= CROSS_APPS).map(([club]) => club),
      era: ERA_STARTS.filter((start) => start <= middle).length - 1,
      group: group(data.players.get(player)?.pos),
      fame: total + 2 * big + 2 * goals,
    })
  }
  pool.sort((a, b) => a.id - b.id)
  return { data, apps, early, clubs, pool }
}

function setKey(ids: number[]): string {
  return [...ids].sort((a, b) => a - b).join("-")
}

export function esleSetKey(puzzle: EslePuzzle): string {
  return setKey(puzzle.players.map((player) => player.id))
}

// Players with CROSS_APPS+ apps at a shown club other than their own.
export function esleCrossed(puzzle: EslePuzzle): number {
  const answer = esleAnswer(puzzle)
  return puzzle.players.filter((player, index) =>
    puzzle.clubs.some((club, column) => club.id !== answer[index] && player.apps[column] >= CROSS_APPS)
  ).length
}

function crossedCount(picked: EsleCandidate[]): number {
  const tops = picked.map((entry) => entry.top)
  return picked.filter((entry) => entry.crosses.some((club) => tops.includes(club))).length
}

function linked(candidate: EsleCandidate, picked: EsleCandidate[]): boolean {
  return picked.some((entry) => candidate.crosses.includes(entry.top) || entry.crosses.includes(candidate.top))
}

function pairKey(a: number, b: number): string {
  return a < b ? `${a}-${b}` : `${b}-${a}`
}

function fits(candidate: EsleCandidate, picked: EsleCandidate[], together: Set<string>): boolean {
  if (picked.some((entry) => entry.top === candidate.top || together.has(pairKey(entry.id, candidate.id)))) return false
  if (ESLE_BIG.includes(candidate.top) && picked.filter((entry) => ESLE_BIG.includes(entry.top)).length >= ESLE_MAX_BIG) return false
  if (picked.filter((entry) => entry.era === candidate.era).length >= PER_ERA) return false
  const limit = candidate.group === "GK" ? 1 : PER_GROUP
  return picked.filter((entry) => entry.group === candidate.group).length < limit
}

function weightedPick<T>(items: T[], weight: (item: T) => number, random: () => number): T {
  const weights = items.map(weight)
  let left = random() * weights.reduce((sum, value) => sum + value, 0)
  for (let index = 0; index < items.length; index += 1) {
    left -= weights[index]
    if (left <= 0) return items[index]
  }
  return items[items.length - 1]
}

function pickFive(
  open: EsleCandidate[],
  weight: (candidate: EsleCandidate) => number,
  together: Set<string>,
  random: () => number
): EsleCandidate[] | null {
  const picked: EsleCandidate[] = []
  while (picked.length < PLAYERS) {
    const options = open.filter((candidate) => fits(candidate, picked, together))
    if (options.length === 0) return null
    picked.push(weightedPick(options, (candidate) => weight(candidate) * (linked(candidate, picked) ? LINK_BONUS : 1), random))
  }
  return picked
}

const collator = new Intl.Collator("tr")

function clubRef(context: EsleContext, id: number) {
  return { id, name: clubName(context.data, id) }
}

function toPuzzle(context: EsleContext, picked: EsleCandidate[], random: () => number): EslePuzzle {
  const clubs = picked.map((entry) => clubRef(context, entry.top)).sort((a, b) => collator.compare(a.name, b.name))
  const players = shuffle(picked, random).map(({ id }) => ({
    id,
    name: context.data.players.get(id)?.name ?? String(id),
    apps: clubs.map((club) => context.apps.get(id)?.get(club.id) ?? 0),
  }))
  return { players, clubs }
}

// Every two players of a day.
export function eslePairKeys(puzzle: EslePuzzle): string[] {
  const ids = puzzle.players.map((player) => player.id)
  return ids.flatMap((a, index) => ids.slice(index + 1).map((b) => pairKey(a, b)))
}

// Players are weighted by fame, less for each earlier day they appeared on.
export function generateEsle(context: EsleContext, dateKey: string, previous: Record<string, EslePuzzle>): EslePuzzle {
  const random = seededRandom(`esle:${dateKey}`)
  const since = addDays(dateKey, 1 - ESLE_REPEAT_DAYS)
  const recent = new Set<number>()
  const uses = new Map<number, number>()
  const together = new Set<string>()
  const sets = new Set<string>()
  for (const [key, puzzle] of Object.entries(previous)) {
    if (key >= dateKey) continue
    sets.add(esleSetKey(puzzle))
    if (key >= addDays(dateKey, -ESLE_TOGETHER_DAYS)) for (const pair of eslePairKeys(puzzle)) together.add(pair)
    for (const { id } of puzzle.players) {
      uses.set(id, (uses.get(id) ?? 0) + 1)
      if (key >= since) recent.add(id)
    }
  }
  const open = context.pool.filter((candidate) => !recent.has(candidate.id))
  const weight = (candidate: EsleCandidate) => (candidate.fame / (1 + (uses.get(candidate.id) ?? 0))) ** 2
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    const picked = pickFive(open, weight, together, random)
    if (!picked || crossedCount(picked) < ESLE_MIN_CROSSED || sets.has(setKey(picked.map((entry) => entry.id)))) continue
    return toPuzzle(context, picked, random)
  }
  throw new Error(`esle: no puzzle for ${dateKey}`)
}

// Problems with a day's puzzle; empty when valid.
export function esleCheck(context: EsleContext, puzzle: EslePuzzle): string[] {
  const errors: string[] = []
  const clubIds = puzzle.clubs.map((club) => club.id)
  if (puzzle.players.length !== PLAYERS || new Set(puzzle.players.map((player) => player.id)).size !== PLAYERS) {
    errors.push(`needs ${PLAYERS} distinct players`)
  }
  if (clubIds.length !== PLAYERS || new Set(clubIds).size !== PLAYERS) errors.push(`needs ${PLAYERS} distinct clubs`)
  for (const club of puzzle.clubs) {
    if (!context.clubs.has(club.id)) errors.push(`${club.name} is not a long-time club`)
    if (club.name !== clubName(context.data, club.id)) errors.push(`${club.name} is not today's name`)
  }
  if (clubIds.filter((id) => ESLE_BIG.includes(id)).length > ESLE_MAX_BIG) errors.push(`more than ${ESLE_MAX_BIG} big clubs`)
  const tops: number[] = []
  for (const player of puzzle.players) {
    if (context.data.players.get(player.id)?.name !== player.name) errors.push(`unknown player ${player.id}`)
    if (context.early.has(player.id)) errors.push(`${player.name} played before 2000/01`)
    const byClub = context.apps.get(player.id) ?? new Map<number, number>()
    if (player.apps.join() !== clubIds.map((id) => byClub.get(id) ?? 0).join()) errors.push(`${player.name} apps do not match`)
    const top = esleTop(byClub)
    if (top === null || !clubIds.includes(top)) errors.push(`${player.name} has no clear top club among the shown`)
    else tops.push(top)
  }
  if (new Set(tops).size !== tops.length) errors.push("two players share a top club")
  if (esleCrossed(puzzle) < ESLE_MIN_CROSSED) errors.push(`fewer than ${ESLE_MIN_CROSSED} crossed players`)
  return errors
}
