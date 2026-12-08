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

export type KopruGuess = { player: number; name: string; ok: boolean }

export type KopruState = { guesses: KopruGuess[] }

export type KopruResult = "ok" | "no" | "duplicate" | "over"

export function kopruInitialState(): KopruState {
  return { guesses: [] }
}

export function kopruPuzzleId(puzzle: KopruPuzzle): string {
  return `${puzzle.a.id}-${puzzle.b.id}`
}

// a, then every accepted guess.
export function kopruChain(puzzle: KopruPuzzle, state: KopruState): number[] {
  return [puzzle.a.id, ...state.guesses.filter((guess) => guess.ok).map((guess) => guess.player)]
}

export function kopruSolved(puzzle: KopruPuzzle, state: KopruState, teams: KopruTeams): boolean {
  return kopruLink(teams, kopruChain(puzzle, state).at(-1)!, puzzle.b.id) !== null
}

export function kopruFinished(puzzle: KopruPuzzle, state: KopruState, teams: KopruTeams): boolean {
  return kopruSolved(puzzle, state, teams) || state.guesses.length >= KOPRU_GUESSES
}

export function kopruGuess(
  puzzle: KopruPuzzle,
  state: KopruState,
  teams: KopruTeams,
  guess: { player: number; name: string }
): { state: KopruState; result: KopruResult } {
  if (kopruFinished(puzzle, state, teams)) return { state, result: "over" }
  const chain = kopruChain(puzzle, state)
  // A player already rejected against the same last player is not charged again.
  const sinceLast = state.guesses.slice(state.guesses.map((entry) => entry.ok).lastIndexOf(true) + 1)
  if ([...chain, puzzle.b.id, ...sinceLast.map((entry) => entry.player)].includes(guess.player)) {
    return { state, result: "duplicate" }
  }
  const ok = kopruLink(teams, chain.at(-1)!, guess.player) !== null
  return { state: { guesses: [...state.guesses, { ...guess, ok }] }, result: ok ? "ok" : "no" }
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
  const used = kopruSolved(puzzle, state, teams) ? state.guesses.length : "X"
  const squares = state.guesses.map((guess) => (guess.ok ? "🟩" : "🟥")).join("")
  return [`Köprü #${number}`, `${used}/${KOPRU_GUESSES} · en kısa ${puzzle.route.length}`, squares, url].join("\n")
}
