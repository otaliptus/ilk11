import { eraClubName } from "@/lib/games/club-names"
import { flagCode } from "@/lib/games/flags"
import {
  KIM_FIRST_SEASON,
  KIM_LAST_SEASON,
  KIM_PLAYER_SHARDS,
  type KimPlayerMeta,
  type KimPlayers,
  kimGroup,
  kimPlayerShard,
} from "@/lib/games/kim"
import { seededRandom } from "@/lib/games/rng"
import type { KimPuzzle } from "@/lib/games/types"
import { type Dataset, type Rosters, clubName } from "./dataset"
import { countryLabel } from "./labels"
import { addDays } from "./schedule-file"

// Galatasaray, Fenerbahçe, Beşiktaş, Trabzonspor.
export const KIM_BIG = [141, 36, 114, 449]
// No answer twice within this many days.
export const KIM_REPEAT_DAYS = 180

// big: [apps, goals] for each big club.
type Stats = {
  first: number
  last: number
  goals: number
  apps: number
  big: Array<[number, number]>
  clubs: number[]
  left: Map<number, number>
}

export type KimContext = {
  data: Dataset
  stats: Map<number, Stats>
  // Answer ids, sorted.
  pool: number[]
}

// Every searchable player's recorded career through the current snapshot, including debutants.
function playerStats(everyone: Dataset, rosters: Rosters): Map<number, Stats> {
  const stats = new Map<number, Stats>()
  for (const [player, stints] of everyone.byPlayer) {
    const done = stints.filter((stint) => stint.season <= KIM_LAST_SEASON).sort((a, b) => a.season - b.season)
    // Only club membership includes the Cup. Keep the league dates and all totals unchanged.
    const left = new Map<number, number>()
    for (const stint of rosters.byPlayer.get(player) ?? []) {
      if (stint.season <= KIM_LAST_SEASON) left.set(stint.club, stint.season)
    }
    const at = (club: number) => done.filter((stint) => stint.club === club)
    const first = Math.min(...stints.map((stint) => stint.season))
    stats.set(player, {
      first,
      last: done.at(-1)?.season ?? first,
      goals: done.reduce((sum, stint) => sum + stint.goals, 0),
      apps: done.reduce((sum, stint) => sum + stint.apps, 0),
      big: KIM_BIG.map((club) => [
        at(club).reduce((sum, stint) => sum + stint.apps, 0),
        at(club).reduce((sum, stint) => sum + stint.goals, 0),
      ]),
      clubs: [...left.keys()],
      left,
    })
  }
  return stats
}

// Answers started in 2001/02 or later and are well known: 250+ apps, 60+ goals, 80+ apps for one big club or
// 45+ apps and 15+ goals for one big club.
export function kimContext(data: Dataset, everyone: Dataset, rosters: Rosters): KimContext {
  const stats = playerStats(everyone, rosters)
  const pool = [...stats]
    .filter(
      ([, { first, apps, goals, big }]) =>
        first > KIM_FIRST_SEASON &&
        (apps >= 250 || goals >= 60 || big.some(([clubApps, clubGoals]) => clubApps >= 80 || (clubApps >= 45 && clubGoals >= 15)))
    )
    .map(([player]) => player)
    .sort((a, b) => a - b)
  return { data, stats, pool }
}

export function kimPuzzle(context: KimContext, player: number): KimPuzzle {
  const stats = context.stats.get(player)!
  const info = context.data.players.get(player)!
  return {
    player,
    name: info.name,
    first: stats.first,
    last: stats.last,
    goals: stats.goals,
    apps: stats.apps,
    nat: countryLabel(info.nat[0]),
    group: kimGroup(info.pos),
    clubs: stats.clubs.map((club) => ({
      id: club,
      name: eraClubName(club, stats.left.get(club)!) ?? clubName(context.data, club),
    })),
  }
}

function era(first: number): number {
  return Math.min(2020, first - (first % 5))
}

// One club, 2–5 clubs, 6+ clubs.
function clubBand(clubs: number): number {
  return clubs === 1 ? 0 : clubs <= 5 ? 1 : 2
}

// The least used answers not seen in the last KIM_REPEAT_DAYS days; among them, the group, era and number of
// clubs furthest below their share of the pool over all earlier days.
export function generateKim(context: KimContext, dateKey: string, days: Record<string, KimPuzzle>): KimPuzzle {
  const random = seededRandom(`kim:${dateKey}`)
  const blocked = new Set<number>()
  const uses = new Map<number, number>()
  const earlier: number[] = []
  for (const [key, entry] of Object.entries(days)) {
    if (key >= dateKey) continue
    uses.set(entry.player, (uses.get(entry.player) ?? 0) + 1)
    if (key >= addDays(dateKey, -KIM_REPEAT_DAYS)) blocked.add(entry.player)
    earlier.push(entry.player)
  }
  const open = context.pool.filter((player) => !blocked.has(player))
  if (open.length === 0) throw new Error(`kim: no answer for ${dateKey}`)
  const least = Math.min(...open.map((player) => uses.get(player) ?? 0))
  const keys = [
    (player: number) => kimGroup(context.data.players.get(player)?.pos),
    (player: number) => era(context.stats.get(player)!.first),
    (player: number) => clubBand(context.stats.get(player)!.clubs.length),
  ]
  const count = (players: number[], key: (player: number) => number) => {
    const counts = new Map<number, number>()
    for (const player of players) counts.set(key(player), (counts.get(key(player)) ?? 0) + 1)
    return counts
  }
  const shares = keys.map((key) => count(context.pool, key))
  const seen = keys.map((key) => count(earlier, key))
  const due = (player: number) =>
    keys.reduce((sum, key, index) => {
      const value = key(player)
      return sum + ((shares[index].get(value) ?? 0) / context.pool.length) * (earlier.length + 1) - (seen[index].get(value) ?? 0)
    }, 0)
  const scored = open
    .filter((player) => (uses.get(player) ?? 0) === least)
    .map((player) => ({ player, score: due(player) + random() / 2 }))
  return kimPuzzle(context, scored.reduce((a, b) => (b.score > a.score ? b : a)).player)
}

// Problems with a day's answer; empty when valid. fresh: also check it against the data.
export function kimCheck(
  context: KimContext,
  dateKey: string,
  entry: KimPuzzle,
  days: Record<string, KimPuzzle>,
  fresh: boolean
): string[] {
  const errors: string[] = []
  for (const [key, other] of Object.entries(days)) {
    if (key < dateKey && key >= addDays(dateKey, -KIM_REPEAT_DAYS) && other.player === entry.player) {
      errors.push(`${entry.name} repeats ${key}`)
    }
  }
  if (!fresh) return errors
  if (!context.pool.includes(entry.player)) errors.push(`${entry.name} is not an answer`)
  else if (JSON.stringify(kimPuzzle(context, entry.player)) !== JSON.stringify(entry)) errors.push(`${entry.name} changed in the data`)
  return errors
}

// Every player in the search index.
export function kimPlayers(context: KimContext): KimPlayers {
  const nats: Array<[string, string]> = []
  const natIndex = new Map<string, number>()
  const players: Record<string, number[]> = {}
  for (const [player, stats] of [...context.stats].sort((a, b) => a[0] - b[0])) {
    const info = context.data.players.get(player)
    const country = info?.nat[0] ?? ""
    if (!natIndex.has(country)) {
      natIndex.set(country, nats.length)
      nats.push([countryLabel(country), flagCode(countryLabel(country))])
    }
    players[player] = [stats.first, stats.goals, stats.apps, natIndex.get(country)!, kimGroup(info?.pos), stats.last, ...stats.clubs]
  }
  return { nats, players }
}

// Partition every player in the search index into KIM_PLAYER_SHARDS deterministic ID-modulo shards.
export function kimPlayerShards({ nats, players }: KimPlayers): {
  meta: KimPlayerMeta
  shards: Record<number, Record<string, number[]>>
} {
  const shards: Record<number, Record<string, number[]>> = {}
  for (let bucket = 0; bucket < KIM_PLAYER_SHARDS; bucket += 1) {
    shards[bucket] = {}
  }
  for (const [id, row] of Object.entries(players)) {
    shards[kimPlayerShard(Number(id))][id] = row
  }
  return { meta: { nats }, shards }
}
