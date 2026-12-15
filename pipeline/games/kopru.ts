import { KOPRU_FIRST_SEASON, KOPRU_LAST_SEASON, KOPRU_MIN_APPS, type KopruSquads } from "@/lib/games/kopru"
import { seededRandom } from "@/lib/games/rng"
import type { KopruPlayer, KopruPuzzle } from "@/lib/games/types"
import { type Dataset, type Rosters, clubName } from "./dataset"
import { addDays } from "./schedule-file"

const BIG = [141, 36, 114, 449]
const MIN_ROUTES = 10
const NOTABLE_APPS = 100
const REPEAT_DAYS = 60

export function kopruSquads(data: Rosters): KopruSquads {
  const groups = new Map<string, { club: number; season: number; league: number[]; cup: number[] }>()
  for (const { club, season, player, apps, cupOnly } of data.stints) {
    if (season < KOPRU_FIRST_SEASON || season > KOPRU_LAST_SEASON || apps < KOPRU_MIN_APPS) continue
    const key = `${club}:${season}`
    const group = groups.get(key) ?? { club, season, league: [], cup: [] }
    if (cupOnly) group.cup.push(player)
    else group.league.push(player)
    groups.set(key, group)
  }
  const rows = [...groups.values()].sort((a, b) => a.season - b.season || a.club - b.club)
  const clubs = Object.fromEntries([...new Set(rows.map(({ club }) => club))].map((club) => [club, clubName(data, club)]))
  const numeric = (a: number, b: number) => a - b
  return {
    clubs,
    squads: rows.map(({ club, season, league, cup }) => [club, season, ...league.sort(numeric), ...cup.sort(numeric)]),
    leagueCounts: rows.map(({ league }) => league.length),
  }
}

export type KopruGraph = Map<number, Set<number>>

export function kopruGraph(squads: KopruSquads): KopruGraph {
  const graph: KopruGraph = new Map()
  for (const [, , ...players] of squads.squads) {
    for (const player of players) {
      const mates = graph.get(player) ?? new Set<number>()
      for (const other of players) if (other !== player) mates.add(other)
      graph.set(player, mates)
    }
  }
  return graph
}

// Every shortest route from a to b, without a and b, when 1 or 2 players sit between them; otherwise null.
export function kopruRoutesFrom(graph: KopruGraph, a: number): (b: number) => number[][] | null {
  const first = graph.get(a) ?? new Set<number>()
  // Players two steps from a, with the teammates of a that reach them.
  const second = new Map<number, number[]>()
  for (const x of first) {
    for (const y of graph.get(x) ?? []) {
      if (y === a || first.has(y)) continue
      second.set(y, [...(second.get(y) ?? []), x])
    }
  }
  return (b) => {
    if (b === a || first.has(b)) return null
    const via = second.get(b)
    if (via) return via.map((x) => [x])
    const routes: number[][] = []
    for (const y of graph.get(b) ?? []) for (const x of second.get(y) ?? []) routes.push([x, y])
    return routes.length > 0 ? routes : null
  }
}

// A historical teammate can shorten a scheduled two-player route without changing either endpoint.
export function kopruFresh(data: Rosters, graph: KopruGraph, puzzle: KopruPuzzle): KopruPuzzle {
  if (puzzle.route.length !== 2) return puzzle
  const other = graph.get(puzzle.b.id)
  // Show the most experienced new bridge first. Every matching player is still a valid answer.
  let best: KopruPlayer | undefined
  let mostApps = -1
  for (const id of graph.get(puzzle.a.id) ?? []) {
    if (!other?.has(id)) continue
    const apps = data.byPlayer.get(id)!.reduce((sum, stint) => sum + stint.apps, 0)
    if (apps > mostApps) {
      best = { id, name: data.players.get(id)!.name }
      mostApps = apps
    }
  }
  return best ? { ...puzzle, route: [best] } : puzzle
}

// The puzzle's route must still be one of the shortest routes.
export function kopruCheck(graph: KopruGraph, puzzle: KopruPuzzle): string | null {
  const routes = kopruRoutesFrom(graph, puzzle.a.id)(puzzle.b.id)
  if (!routes) return "no route with 1 or 2 players between"
  const route = puzzle.route.map((player) => player.id).join("-")
  if (!routes.some((entry) => entry.join("-") === route)) return `route ${route} is not a shortest route`
  return null
}

type Stats = { apps: number; goals: number; big: number }

function playerStats(data: Dataset): Map<number, Stats> {
  const stats = new Map<number, Stats>()
  for (const [player, stints] of data.byPlayer) {
    const done = stints.filter((stint) => stint.season >= KOPRU_FIRST_SEASON && stint.season <= KOPRU_LAST_SEASON)
    const big = BIG.map((club) => done.filter((stint) => stint.club === club).reduce((sum, stint) => sum + stint.apps, 0))
    stats.set(player, {
      apps: done.reduce((sum, stint) => sum + stint.apps, 0),
      goals: done.reduce((sum, stint) => sum + stint.goals, 0),
      big: Math.max(...big),
    })
  }
  return stats
}

export type KopruContext = {
  data: Rosters
  graph: KopruGraph
  stats: Map<number, Stats>
  pool: number[]
  // Club-seasons in every season with any number of apps, plus a season without a match between two at the same club.
  seasons: Map<number, Set<string>>
}

// Pick familiar endpoints using league statistics, but check links in the full playable graph.
export function kopruContext(data: Dataset, everyone: Rosters): KopruContext {
  const graph = kopruGraph(kopruSquads(everyone))
  const stats = playerStats(data)
  // Endpoints: 80+ apps for one big club, 60+ goals or 250+ apps.
  const pool = [...stats.keys()]
    .filter((player) => {
      const { apps, goals, big } = stats.get(player)!
      return big >= 80 || goals >= 60 || apps >= 250
    })
    .sort((a, b) => a - b)
  const seasons = new Map<number, Set<string>>()
  for (const [player, stints] of everyone.byPlayer) {
    const played = new Set(stints.map((stint) => stint.season))
    const set = new Set(stints.map((stint) => `${stint.club}:${stint.season}`))
    for (const stint of stints) {
      if (!played.has(stint.season + 1) && set.has(`${stint.club}:${stint.season + 2}`)) set.add(`${stint.club}:${stint.season + 1}`)
    }
    seasons.set(player, set)
  }
  return { data: everyone, graph, stats, pool, seasons }
}

function playedTogether(context: KopruContext, a: number, b: number): boolean {
  const other = context.seasons.get(b) ?? new Set<string>()
  return [...(context.seasons.get(a) ?? [])].some((key) => other.has(key))
}

function fame(context: KopruContext, player: number): number {
  const { apps, goals, big } = context.stats.get(player)!
  return apps + 2 * big + 2 * goals
}

function notable(context: KopruContext, player: number): boolean {
  return (context.stats.get(player)?.apps ?? 0) >= NOTABLE_APPS
}

// Many routes, mostly through players with 100+ apps, and not all through the same player.
export function kopruRoutesOk(context: KopruContext, routes: number[][]): boolean {
  const good = routes.filter((route) => route.every((player) => notable(context, player))).length
  const firsts = new Set(routes.map((route) => route[0])).size
  const lasts = new Set(routes.map((route) => route.at(-1))).size
  return routes.length >= MIN_ROUTES && good * 2 > routes.length && firsts >= 3 && lasts >= 3
}

// Weighted shuffle: heavier items tend to come first.
function weightedOrder<T>(items: T[], weight: (item: T) => number, random: () => number): T[] {
  return items
    .map((item) => ({ item, key: -Math.log(1 - random()) / weight(item) }))
    .sort((a, b) => a.key - b.key)
    .map(({ item }) => item)
}

// The route whose least-capped player has the most apps.
function bestRoute(context: KopruContext, routes: number[][]): number[] {
  const score = (route: number[]) => {
    const apps = route.map((player) => context.stats.get(player)?.apps ?? 0)
    return Math.min(...apps) * 10_000 + apps.reduce((sum, value) => sum + value, 0)
  }
  return routes.reduce((best, route) => (score(route) > score(best) ? route : best))
}

export function generateKopru(context: KopruContext, dateKey: string, previous: Record<string, KopruPuzzle>): KopruPuzzle {
  const random = seededRandom(`kopru:${dateKey}`)
  const since = addDays(dateKey, -REPEAT_DAYS)
  const recent = new Set(
    Object.entries(previous)
      .filter(([key]) => key >= since && key < dateKey)
      .flatMap(([, puzzle]) => [puzzle.a.id, puzzle.b.id])
  )
  const pairs = new Set(Object.values(previous).map((puzzle) => [puzzle.a.id, puzzle.b.id].sort().join("-")))
  const length = random() < 0.5 ? 1 : 2
  const open = context.pool.filter((player) => !recent.has(player))
  const ref = (id: number): KopruPlayer => ({ id, name: context.data.players.get(id)?.name ?? String(id) })

  for (const a of weightedOrder(open, (player) => fame(context, player), random)) {
    const routesTo = kopruRoutesFrom(context.graph, a)
    const options: Array<{ b: number; routes: number[][] }> = []
    for (const b of open) {
      if (pairs.has([a, b].sort().join("-"))) continue
      const routes = routesTo(b)
      if (!routes || routes[0].length !== length || !kopruRoutesOk(context, routes)) continue
      if (playedTogether(context, a, b)) continue
      options.push({ b, routes })
    }
    if (options.length === 0) continue
    const { b, routes } = weightedOrder(options, (option) => fame(context, option.b), random)[0]
    return { a: ref(a), b: ref(b), route: bestRoute(context, routes).map(ref) }
  }
  throw new Error(`kopru: no puzzle for ${dateKey}`)
}
