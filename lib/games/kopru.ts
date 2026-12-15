import { STATS_SEASON } from "@/lib/games/season"
import { eraClubName } from "@/lib/games/club-names"
import type { KopruPuzzle } from "@/lib/games/types"

export const KOPRU_GUESSES = 6
export const KOPRU_FIRST_SEASON = 1985
export const KOPRU_LAST_SEASON = STATS_SEASON
export const KOPRU_MIN_APPS = 1

// Rows are [club, season, ...league players, ...Cup-only players]. Older files omit leagueCounts.
export type KopruSquads = { clubs: Record<string, string>; squads: number[][]; leagueCounts?: number[] }

export type KopruLink = { club: string; season: number; viaCup?: true }

// Squads by player, in season order.
export type KopruTeams = { squads: KopruSquads; byPlayer: Map<number, number[]> }

export function kopruTeams(squads: KopruSquads): KopruTeams {
  const byPlayer = new Map<number, number[]>()
  squads.squads.forEach((squad, index) => {
    for (const player of squad.slice(2)) {
      const list = byPlayer.get(player) ?? []
      list.push(index)
      byPlayer.set(player, list)
    }
  })
  return { squads, byPlayer }
}

// The first club-season both played in, or null if they were never teammates.
export function kopruLink(teams: KopruTeams, a: number, b: number): KopruLink | null {
  const other = new Set(teams.byPlayer.get(b) ?? [])
  const index = (teams.byPlayer.get(a) ?? []).find((squad) => other.has(squad))
  if (index === undefined) return null
  const squad = teams.squads.squads[index]
  const [club, season] = squad
  const leagueCount = teams.squads.leagueCounts?.[index]
  const viaCup = leagueCount !== undefined && (squad.indexOf(a, 2) >= leagueCount + 2 || squad.indexOf(b, 2) >= leagueCount + 2)
  const name = eraClubName(club, season) ?? teams.squads.clubs[club] ?? String(club)
  return { club: name, season, ...(viaCup ? { viaCup: true } : {}) }
}

function mates(teams: KopruTeams, player: number): Set<number> {
  const set = new Set<number>()
  for (const index of teams.byPlayer.get(player) ?? []) {
    for (const other of teams.squads.squads[index].slice(2)) if (other !== player) set.add(other)
  }
  return set
}

// Every shortest route from a to b with one or two players between, without a and b; [] if there is none.
export function kopruRoutes(teams: KopruTeams, a: number, b: number): number[][] {
  const fromA = mates(teams, a)
  const fromB = mates(teams, b)
  const one = [...fromA].filter((player) => fromB.has(player))
  if (one.length > 0) return one.map((player) => [player])
  const routes: number[][] = []
  for (const x of fromA) {
    const next = mates(teams, x)
    for (const y of fromB) if (next.has(y)) routes.push([x, y])
  }
  return routes
}

// Players between a and b on the shortest route in the game's teammate data.
export function kopruShortest(puzzle: KopruPuzzle, teams: KopruTeams): number {
  return kopruRoutes(teams, puzzle.a.id, puzzle.b.id)[0]?.length ?? puzzle.route.length
}

export function kopruLinkLabel(link: KopruLink): string {
  return `${link.club} ${link.season}/${String(link.season + 1).slice(-2)}${link.viaCup ? " · Türkiye Kupası" : ""}`
}

// miss: he played with nobody in the chain when guessed, which costs a try.
export type KopruGuess = { player: number; name: string; miss?: boolean }

// top: the chain hanging from a, in order. bottom: the chain leading into b, top to bottom.
// Guesses in neither are on the bench. Old saves have only guesses and are rebuilt from them.
export type KopruState = { guesses: KopruGuess[]; top?: number[]; bottom?: number[]; done?: boolean }

export type KopruResult = "top" | "bottom" | "bench" | "duplicate" | "over"

export type KopruChains = { top: number[]; bottom: number[] }

export function kopruInitialState(): KopruState {
  return { guesses: [], top: [], bottom: [] }
}

export function kopruPuzzleId(puzzle: KopruPuzzle): string {
  return `${puzzle.a.id}-${puzzle.b.id}`
}

const topEnd = (puzzle: KopruPuzzle, chains: KopruChains) => chains.top.at(-1) ?? puzzle.a.id
const bottomEnd = (puzzle: KopruPuzzle, chains: KopruChains) => chains.bottom[0] ?? puzzle.b.id

// Joins below the deepest teammate on a's side or above the nearest on b's side, whichever drops fewer
// players back to the bench. Null if he played with nobody in the chain.
function placed(puzzle: KopruPuzzle, chains: KopruChains, teams: KopruTeams, player: number): KopruChains | null {
  const upper = [puzzle.a.id, ...chains.top]
  const lower = [...chains.bottom, puzzle.b.id]
  let i = upper.length - 1
  while (i >= 0 && !kopruLink(teams, upper[i], player)) i -= 1
  let j = 0
  while (j < lower.length && !kopruLink(teams, lower[j], player)) j += 1
  const topCut = i >= 0 ? upper.length - 1 - i : Infinity
  const bottomCut = j < lower.length ? j : Infinity
  if (topCut === Infinity && bottomCut === Infinity) return null
  if (topCut <= bottomCut) return { top: [...chains.top.slice(0, i), player], bottom: chains.bottom }
  return { top: chains.top, bottom: [player, ...chains.bottom.slice(j)] }
}

export function kopruChains(puzzle: KopruPuzzle, state: KopruState, teams: KopruTeams): KopruChains {
  if (state.top && state.bottom) return { top: state.top, bottom: state.bottom }
  let chains: KopruChains = { top: [], bottom: [] }
  for (const guess of state.guesses) {
    if (kopruLink(teams, topEnd(puzzle, chains), bottomEnd(puzzle, chains))) break
    chains = placed(puzzle, chains, teams, guess.player) ?? chains
  }
  return chains
}

export function kopruBench(puzzle: KopruPuzzle, state: KopruState, teams: KopruTeams): KopruGuess[] {
  const chains = kopruChains(puzzle, state, teams)
  const used = new Set([...chains.top, ...chains.bottom])
  return state.guesses.filter((guess) => !used.has(guess.player))
}

// Whether each guess cost a try. Old saves have no flags: a guess on the bench counts as a miss.
function missFlags(puzzle: KopruPuzzle, state: KopruState, teams: KopruTeams): boolean[] {
  if (state.guesses.some((guess) => guess.miss !== undefined)) return state.guesses.map((guess) => guess.miss ?? false)
  const bench = new Set(kopruBench(puzzle, state, teams).map((guess) => guess.player))
  return state.guesses.map((guess) => bench.has(guess.player))
}

export function kopruMisses(puzzle: KopruPuzzle, state: KopruState, teams: KopruTeams): number {
  return missFlags(puzzle, state, teams).filter(Boolean).length
}

export function kopruSolved(puzzle: KopruPuzzle, state: KopruState, teams: KopruTeams): boolean {
  const chains = kopruChains(puzzle, state, teams)
  return kopruLink(teams, topEnd(puzzle, chains), bottomEnd(puzzle, chains)) !== null
}

// Out of tries ends the game once no bench player fits the chain.
export function kopruFinished(puzzle: KopruPuzzle, state: KopruState, teams: KopruTeams): boolean {
  if (kopruSolved(puzzle, state, teams) || state.done) return true
  if (kopruMisses(puzzle, state, teams) < KOPRU_GUESSES) return false
  const chains = kopruChains(puzzle, state, teams)
  return !kopruBench(puzzle, state, teams).some((guess) => placed(puzzle, chains, teams, guess.player))
}

export function kopruGuess(
  puzzle: KopruPuzzle,
  state: KopruState,
  teams: KopruTeams,
  guess: { player: number; name: string }
): { state: KopruState; result: KopruResult } {
  if (kopruFinished(puzzle, state, teams) || kopruMisses(puzzle, state, teams) >= KOPRU_GUESSES) return { state, result: "over" }
  if ([puzzle.a.id, puzzle.b.id, ...state.guesses.map((entry) => entry.player)].includes(guess.player)) {
    return { state, result: "duplicate" }
  }
  const chains = kopruChains(puzzle, state, teams)
  const next = placed(puzzle, chains, teams, guess.player)
  const flags = missFlags(puzzle, state, teams)
  const guesses = [
    ...state.guesses.map((entry, index) => ({ ...entry, miss: flags[index] })),
    { player: guess.player, name: guess.name, miss: !next },
  ]
  return {
    state: { ...state, guesses, ...(next ?? chains) },
    result: !next ? "bench" : next.top.at(-1) === guess.player ? "top" : "bottom",
  }
}

// A bench player joins the chain if he played with anyone in it; this costs no try.
export function kopruFromBench(puzzle: KopruPuzzle, state: KopruState, teams: KopruTeams, player: number): KopruState | null {
  if (kopruFinished(puzzle, state, teams)) return null
  if (!kopruBench(puzzle, state, teams).some((guess) => guess.player === player)) return null
  const next = placed(puzzle, kopruChains(puzzle, state, teams), teams, player)
  return next ? { ...state, ...next } : null
}

// An end player goes back to the bench; this costs no try.
export function kopruToBench(puzzle: KopruPuzzle, state: KopruState, teams: KopruTeams, player: number): KopruState {
  if (kopruFinished(puzzle, state, teams)) return state
  const chains = kopruChains(puzzle, state, teams)
  if (chains.top.at(-1) === player) return { ...state, ...chains, top: chains.top.slice(0, -1) }
  if (chains.bottom[0] === player) return { ...state, ...chains, bottom: chains.bottom.slice(1) }
  return state
}

export function kopruGiveUp(state: KopruState): KopruState {
  return { ...state, done: true }
}

// Tries left when solved: 6 with no misses.
export function kopruScore(puzzle: KopruPuzzle, state: KopruState, teams: KopruTeams): number {
  return kopruSolved(puzzle, state, teams) ? Math.max(1, KOPRU_GUESSES - kopruMisses(puzzle, state, teams)) : 0
}

export function kopruShareText(
  puzzle: KopruPuzzle,
  state: KopruState,
  teams: KopruTeams,
  number: number,
  url: string,
  shortest = kopruShortest(puzzle, teams)
): string {
  const misses = kopruMisses(puzzle, state, teams)
  const result = kopruSolved(puzzle, state, teams) ? `${misses} yanlış` : "X"
  const squares = missFlags(puzzle, state, teams)
    .map((miss) => (miss ? "🟥" : "🟩"))
    .join("")
  return [`Köprü #${number}`, `${result} · en kısa ${shortest}`, squares, url].join("\n")
}
