import { seededRandom, shuffle } from "@/lib/games/rng"
import type { ClubRef, FazlalikPuzzle, FazlalikRound } from "@/lib/games/types"
import { type Dataset, type Stint, clubName } from "./dataset"
import { addDays } from "./schedule-file"

export const FAZLALIK_BIG = [141, 36, 114, 449]
const FIRST_SEASON = 2000
const LAST_SEASON = 2025
const MIN_APPS = 15
// Trios come from clubs with 6+ Süper Lig seasons since 2000/01.
const MIN_CLUB_SEASONS = 6
// One round per era a day.
const ERAS = [2000, 2005, 2010, 2015, 2020]
const ROUNDS = ERAS.length
const REPEAT_DAYS = 7

type Stats = { apps: number; goals: number; big: number; bigTotal: number; top: number }

type Group = "GK" | "DF" | "MF" | "FW"

function group(pos: string | undefined): Group {
  if (pos === "Goalkeeper") return "GK"
  if (/Back|Sweeper|Defender/.test(pos ?? "")) return "DF"
  if (/Midfield/.test(pos ?? "")) return "MF"
  return "FW"
}

// Completed seasons since 2000/01.
function done(data: Dataset): Stint[] {
  return data.stints.filter((stint) => stint.season >= FIRST_SEASON && stint.season <= LAST_SEASON)
}

function playerStats(data: Dataset): Map<number, Stats> {
  const byClub = new Map<number, Map<number, number>>()
  const stats = new Map<number, Stats>()
  for (const stint of done(data)) {
    const clubs = byClub.get(stint.player) ?? new Map<number, number>()
    clubs.set(stint.club, (clubs.get(stint.club) ?? 0) + stint.apps)
    byClub.set(stint.player, clubs)
    const entry = stats.get(stint.player) ?? { apps: 0, goals: 0, big: 0, bigTotal: 0, top: 0 }
    stats.set(stint.player, { ...entry, apps: entry.apps + stint.apps, goals: entry.goals + stint.goals })
  }
  for (const [player, clubs] of byClub) {
    const big = FAZLALIK_BIG.map((club) => clubs.get(club) ?? 0)
    const entry = stats.get(player)!
    stats.set(player, { ...entry, big: Math.max(...big), bigTotal: big.reduce((sum, apps) => sum + apps, 0), top: Math.max(...clubs.values()) })
  }
  return stats
}

// 80+ apps for one big club, or 100+ apps and one of: 50+ goals, 40+ apps for big clubs, 200+ apps with 160+ at one club, 250+ apps.
function isKnown({ apps, goals, big, bigTotal, top }: Stats): boolean {
  if (big >= 80) return true
  if (apps < 100) return false
  return goals >= 50 || (apps >= 120 && bigTotal >= 40) || (apps >= 200 && top >= 160) || apps >= 250
}

type Trio = { club: number; players: number[]; seasons: number[] }

export type FazlalikContext = {
  data: Dataset
  stats: Map<number, Stats>
  known: Set<number>
  // Every club each player played for, any season since 1985/86.
  clubs: Map<number, Set<number>>
  // Known players with 15+ apps, by season.
  regulars: Map<number, Stint[]>
  trios: Trio[]
}

function trioKey(players: number[]): string {
  return [...players].sort((a, b) => a - b).join("-")
}

// everyone: the dataset with all seasons, so the odd one never played for the club and no other three ever shared a club.
export function fazlalikContext(data: Dataset, everyone: Dataset): FazlalikContext {
  const stats = playerStats(data)
  const known = new Set([...stats].filter(([, entry]) => isKnown(entry)).map(([player]) => player))
  const clubs = new Map<number, Set<number>>()
  for (const stint of everyone.stints) clubs.set(stint.player, (clubs.get(stint.player) ?? new Set<number>()).add(stint.club))
  const regulars = new Map<number, Stint[]>()
  const clubSeasons = new Map<number, Set<number>>()
  for (const stint of done(data)) {
    clubSeasons.set(stint.club, (clubSeasons.get(stint.club) ?? new Set<number>()).add(stint.season))
    if (stint.apps < MIN_APPS || !known.has(stint.player)) continue
    regulars.set(stint.season, [...(regulars.get(stint.season) ?? []), stint])
  }
  const found = new Map<string, Trio>()
  const away = new Set<string>()
  for (const [season, stints] of regulars) {
    const squads = new Map<number, number[]>()
    for (const stint of stints) squads.set(stint.club, [...(squads.get(stint.club) ?? []), stint.player])
    for (const [club, squad] of squads) {
      if (clubSeasons.get(club)!.size < MIN_CLUB_SEASONS) continue
      squad.sort((a, b) => a - b)
      for (let i = 0; i < squad.length; i += 1) {
        for (let j = i + 1; j < squad.length; j += 1) {
          for (let k = j + 1; k < squad.length; k += 1) {
            const players = [squad[i], squad[j], squad[k]]
            if (players.filter((player) => group(data.players.get(player)?.pos) === "GK").length > 1) continue
            const key = trioKey(players)
            const trio = found.get(key)
            if (!trio) found.set(key, { club, players, seasons: [season] })
            else if (trio.club === club) trio.seasons.push(season)
            else away.add(key)
          }
        }
      }
    }
  }
  // Three who were teammates at two clubs are left out.
  const trios = [...found].filter(([key]) => !away.has(key)).map(([, trio]) => trio)
  for (const trio of trios) trio.seasons.sort((a, b) => a - b)
  return { data, stats, known, clubs, regulars, trios }
}

function fame(context: FazlalikContext, player: number): number {
  const { apps, goals, big } = context.stats.get(player)!
  return apps + 2 * big + 2 * goals
}

function sharedClub(context: FazlalikContext, players: number[]): boolean {
  const [first, ...rest] = players.map((player) => context.clubs.get(player) ?? new Set<number>())
  return [...first].some((club) => rest.every((clubs) => clubs.has(club)))
}

// Completed seasons since 2000/01 in which all three played for club.
function sharedSeasons(data: Dataset, club: number, players: number[]): number[] {
  const seasons = players.map(
    (player) =>
      new Set(
        (data.byPlayer.get(player) ?? [])
          .filter((stint) => stint.club === club && stint.season >= FIRST_SEASON && stint.season <= LAST_SEASON)
          .map((stint) => stint.season)
      )
  )
  return [...seasons[0]].filter((season) => seasons.every((set) => set.has(season))).sort((a, b) => a - b)
}

function eraOf(season: number): number {
  return ERAS.filter((start) => start <= season).at(-1)!
}

function ref(context: FazlalikContext, id: number): { id: number; name: string } {
  return { id, name: context.data.players.get(id)?.name ?? String(id) }
}

function clubRef(context: FazlalikContext, id: number): ClubRef {
  return { id, name: clubName(context.data, id) }
}

// Weighted shuffle: heavier items tend to come first.
function weightedOrder<T>(items: T[], weight: (item: T) => number, random: () => number): T[] {
  return items
    .map((item) => ({ item, key: -Math.log(1 - random()) / weight(item) }))
    .sort((a, b) => a.key - b.key)
    .map(({ item }) => item)
}

// used: every three of every earlier round's four. taken: players of the last days and of today.
// uses, oddUses: how often each player appeared, and as the odd one, in earlier days.
type Used = {
  used: Set<string>
  taken: Set<number>
  clubs: Set<number>
  uses: Map<number, number>
  oddUses: Map<number, number>
}

// The odd one: known, 15+ apps elsewhere that season, never at the club, no club shared with two of the three,
// not a second goalkeeper. For a big club: a rival big club or a position one of the three plays.
// Otherwise: a position one of the three plays, at a club that is not big.
function oddOptions(context: FazlalikContext, trio: Trio, season: number, { used, taken }: Used): Stint[] {
  const groups = trio.players.map((player) => group(context.data.players.get(player)?.pos))
  const big = FAZLALIK_BIG.includes(trio.club)
  return (context.regulars.get(season) ?? []).filter((stint) => {
    if (taken.has(stint.player) || context.clubs.get(stint.player)?.has(trio.club)) return false
    const own = group(context.data.players.get(stint.player)?.pos)
    if (own === "GK" && groups.includes("GK")) return false
    const rival = FAZLALIK_BIG.includes(stint.club)
    if (big ? !rival && !groups.includes(own) : rival || !groups.includes(own)) return false
    for (let i = 0; i < 3; i += 1) {
      const three = [stint.player, ...trio.players.filter((_, index) => index !== i)]
      if (used.has(trioKey(three)) || sharedClub(context, three)) return false
    }
    return true
  })
}

// A trio from era, weighted to the famous, and an odd one about as famous, ideally a teammate
// of one of them somewhere or, for a big club, at a rival big club.
function makeRound(context: FazlalikContext, era: number, big: boolean, state: Used, random: () => number): FazlalikRound | null {
  const options = context.trios.filter(
    (trio) =>
      FAZLALIK_BIG.includes(trio.club) === big &&
      !state.clubs.has(trio.club) &&
      trio.seasons.some((season) => eraOf(season) === era) &&
      !state.used.has(trioKey(trio.players)) &&
      trio.players.every((player) => !state.taken.has(player))
  )
  // Players seen often in earlier days count for less.
  const weight = (trio: Trio) =>
    Math.min(...trio.players.map((player) => fame(context, player))) ** 2 /
    (1 + trio.players.reduce((sum, player) => sum + (state.uses.get(player) ?? 0), 0) / 30)
  for (const trio of weightedOrder(options, weight, random)) {
    const season = shuffle(
      trio.seasons.filter((entry) => eraOf(entry) === era),
      random
    ).find((entry) => oddOptions(context, trio, entry, state).length > 0)
    if (season === undefined) continue
    const target = trio.players.reduce((sum, player) => sum + fame(context, player), 0) / 3
    const odd = weightedOrder(
      oddOptions(context, trio, season, state),
      (stint) => {
        const own = fame(context, stint.player)
        const linked = trio.players.some((player) => sharedClub(context, [stint.player, player]))
        const rival = big && FAZLALIK_BIG.includes(stint.club)
        const close = (Math.min(own, target) / Math.max(own, target)) ** 2
        return (close * (linked ? 3 : 1) * (rival ? 1.5 : 1)) / (1 + (state.oddUses.get(stint.player) ?? 0)) ** 2
      },
      random
    )[0]
    return {
      players: shuffle([...trio.players, odd.player], random).map((id) => ref(context, id)),
      odd: odd.player,
      club: clubRef(context, trio.club),
      seasons: sharedSeasons(context.data, trio.club, trio.players),
      season,
      oddClub: clubRef(context, odd.club),
    }
  }
  return null
}

// Every three of a round's four.
export function fazlalikThrees(round: FazlalikRound): string[] {
  const ids = round.players.map((player) => player.id)
  return ids.map((left) => trioKey(ids.filter((id) => id !== left)))
}

export function generateFazlalik(
  context: FazlalikContext,
  dateKey: string,
  previous: Record<string, FazlalikPuzzle>
): FazlalikPuzzle {
  const random = seededRandom(`fazlalik:${dateKey}`)
  const since = addDays(dateKey, -REPEAT_DAYS)
  const state: Used = { used: new Set(), taken: new Set(), clubs: new Set(), uses: new Map(), oddUses: new Map() }
  for (const [key, puzzle] of Object.entries(previous)) {
    if (key >= dateKey) continue
    for (const round of puzzle.rounds) {
      for (const three of fazlalikThrees(round)) state.used.add(three)
      for (const player of round.players) {
        state.uses.set(player.id, (state.uses.get(player.id) ?? 0) + 1)
        if (key >= since) state.taken.add(player.id)
      }
      state.oddUses.set(round.odd, (state.oddUses.get(round.odd) ?? 0) + 1)
    }
  }
  // Two or three eras get a big club; an era out of other trios falls back to a big club.
  const bigRounds = random() < 0.5 ? 2 : 3
  const rounds = shuffle(ERAS, random).map((era, index) => {
    const round =
      (index >= bigRounds ? makeRound(context, era, false, state, random) : null) ??
      makeRound(context, era, true, state, random)
    if (!round) throw new Error(`fazlalik: no round from ${era} for ${dateKey}`)
    state.clubs.add(round.club.id)
    for (const player of round.players) state.taken.add(player.id)
    return round
  })
  return { rounds: shuffle(rounds, random) }
}

// Problems with a day's puzzle; empty when valid.
export function fazlalikCheck(context: FazlalikContext, puzzle: FazlalikPuzzle): string[] {
  const errors: string[] = []
  const players = puzzle.rounds.flatMap((round) => round.players.map((player) => player.id))
  if (puzzle.rounds.length !== ROUNDS) errors.push(`${puzzle.rounds.length} rounds`)
  if (new Set(players).size !== players.length) errors.push("a player appears twice")
  if (new Set(puzzle.rounds.map((round) => round.club.id)).size !== puzzle.rounds.length) errors.push("a club appears twice")
  if (puzzle.rounds.filter((round) => FAZLALIK_BIG.includes(round.club.id)).length < 2) errors.push("fewer than 2 big clubs")
  puzzle.rounds.forEach((round, index) => {
    const fail = (message: string) => errors.push(`round ${index + 1}: ${message}`)
    const ids = round.players.map((player) => player.id)
    const trio = ids.filter((id) => id !== round.odd)
    if (ids.length !== 4 || trio.length !== 3) return fail("needs four players with the odd one among them")
    for (const player of round.players) {
      if (context.data.players.get(player.id)?.name !== player.name) fail(`unknown player ${player.id}`)
    }
    const apps = (player: number, club: number) =>
      context.data.byPlayer.get(player)?.find((stint) => stint.season === round.season && stint.club === club)?.apps ?? 0
    if (round.season < FIRST_SEASON || round.season > LAST_SEASON) fail(`season ${round.season}`)
    if (trio.some((player) => apps(player, round.club.id) < MIN_APPS)) fail("the three did not all play 15+ that season")
    if (sharedSeasons(context.data, round.club.id, trio).join() !== round.seasons.join()) fail("wrong shared seasons")
    if (round.oddClub.id === round.club.id || apps(round.odd, round.oddClub.id) < MIN_APPS) fail("odd club")
    if (context.clubs.get(round.odd)?.has(round.club.id)) fail("the odd one played for the club")
    for (const player of trio) {
      if (sharedClub(context, ids.filter((id) => id !== player))) fail("another three shared a club")
    }
    if (round.club.name !== clubName(context.data, round.club.id)) fail("club name")
    if (round.oddClub.name !== clubName(context.data, round.oddClub.id)) fail("odd club name")
  })
  return errors
}
