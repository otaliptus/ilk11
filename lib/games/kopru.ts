import { eraClubName } from "@/lib/games/club-names"
import type { KopruPuzzle } from "@/lib/games/types"

export const KOPRU_GUESSES = 6
export const KOPRU_FIRST_SEASON = 2000
export const KOPRU_LAST_SEASON = 2025
export const KOPRU_MIN_APPS = 10

// public/data/games/squads.json: club names, then [club, season, ...players with 10+ apps] per club-season.
export type KopruSquads = { clubs: Record<string, string>; squads: number[][] }

export type KopruLink = { club: string; season: number }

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
  const [club, season] = teams.squads.squads[index]
  return { club: eraClubName(club, season) ?? teams.squads.clubs[club] ?? String(club), season }
}

export function kopruLinkLabel(link: KopruLink): string {
  return `${link.club} ${link.season}/${String(link.season + 1).slice(-2)}`
}

export type KopruGuess = { player: number; name: string }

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

// Where a player would join: below the top end, above the bottom end, or nowhere.
function placement(puzzle: KopruPuzzle, chains: KopruChains, teams: KopruTeams, player: number): "top" | "bottom" | null {
  if (kopruLink(teams, topEnd(puzzle, chains), player)) return "top"
  if (kopruLink(teams, bottomEnd(puzzle, chains), player)) return "bottom"
  return null
}

function place(chains: KopruChains, player: number, side: "top" | "bottom"): KopruChains {
  return side === "top" ? { ...chains, top: [...chains.top, player] } : { ...chains, bottom: [player, ...chains.bottom] }
}

export function kopruChains(puzzle: KopruPuzzle, state: KopruState, teams: KopruTeams): KopruChains {
  if (state.top && state.bottom) return { top: state.top, bottom: state.bottom }
  let chains: KopruChains = { top: [], bottom: [] }
  for (const guess of state.guesses) {
    if (kopruLink(teams, topEnd(puzzle, chains), bottomEnd(puzzle, chains))) break
    const side = placement(puzzle, chains, teams, guess.player)
    if (side) chains = place(chains, guess.player, side)
  }
  return chains
}

export function kopruBench(puzzle: KopruPuzzle, state: KopruState, teams: KopruTeams): KopruGuess[] {
  const chains = kopruChains(puzzle, state, teams)
  const used = new Set([...chains.top, ...chains.bottom])
  return state.guesses.filter((guess) => !used.has(guess.player))
}

export function kopruSolved(puzzle: KopruPuzzle, state: KopruState, teams: KopruTeams): boolean {
  const chains = kopruChains(puzzle, state, teams)
  return kopruLink(teams, topEnd(puzzle, chains), bottomEnd(puzzle, chains)) !== null
}

// Out of guesses ends the game once no bench player fits either end.
export function kopruFinished(puzzle: KopruPuzzle, state: KopruState, teams: KopruTeams): boolean {
  if (kopruSolved(puzzle, state, teams) || state.done) return true
  if (state.guesses.length < KOPRU_GUESSES) return false
  const chains = kopruChains(puzzle, state, teams)
  return !kopruBench(puzzle, state, teams).some((guess) => placement(puzzle, chains, teams, guess.player))
}

export function kopruGuess(
  puzzle: KopruPuzzle,
  state: KopruState,
  teams: KopruTeams,
  guess: { player: number; name: string }
): { state: KopruState; result: KopruResult } {
  if (kopruFinished(puzzle, state, teams) || state.guesses.length >= KOPRU_GUESSES) return { state, result: "over" }
  if ([puzzle.a.id, puzzle.b.id, ...state.guesses.map((entry) => entry.player)].includes(guess.player)) {
    return { state, result: "duplicate" }
  }
  let chains = kopruChains(puzzle, state, teams)
  const side = placement(puzzle, chains, teams, guess.player)
  if (side) chains = place(chains, guess.player, side)
  return {
    state: { guesses: [...state.guesses, { player: guess.player, name: guess.name }], ...chains },
    result: side ?? "bench",
  }
}

// A bench player joins the chain if he fits an end; this costs no guess.
export function kopruFromBench(puzzle: KopruPuzzle, state: KopruState, teams: KopruTeams, player: number): KopruState | null {
  if (kopruFinished(puzzle, state, teams)) return null
  if (!kopruBench(puzzle, state, teams).some((guess) => guess.player === player)) return null
  const chains = kopruChains(puzzle, state, teams)
  const side = placement(puzzle, chains, teams, player)
  return side ? { ...state, ...place(chains, player, side) } : null
}

// An end player goes back to the bench; this costs no guess.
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

export function kopruScore(puzzle: KopruPuzzle, state: KopruState, teams: KopruTeams): number {
  return kopruSolved(puzzle, state, teams) ? KOPRU_GUESSES + 1 - state.guesses.length : 0
}

export function kopruShareText(
  puzzle: KopruPuzzle,
  state: KopruState,
  teams: KopruTeams,
  number: number,
  url: string
): string {
  const chains = kopruChains(puzzle, state, teams)
  const used = new Set([...chains.top, ...chains.bottom])
  const solved = kopruSolved(puzzle, state, teams)
  const squares = state.guesses.map((guess) => (used.has(guess.player) ? "🟩" : "🟥")).join("")
  return [`Köprü #${number}`, `${solved ? state.guesses.length : "X"}/${KOPRU_GUESSES} · en kısa ${puzzle.route.length}`, squares, url].join(
    "\n"
  )
}
