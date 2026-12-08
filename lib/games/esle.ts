import type { EslePuzzle } from "@/lib/games/types"

export const ESLE_TRIES = 3
export const ESLE_FIRST_SEASON = 2000
export const ESLE_LAST_SEASON = 2025

// pairs[i]: club id for player i, or null. tries: submitted pairs.
export type EsleState = { pairs: Array<number | null>; tries: number[][] }

export function esleInitialState(): EsleState {
  return { pairs: [], tries: [] }
}

export function eslePuzzleId(puzzle: EslePuzzle): string {
  return `${puzzle.players.map((player) => player.id).join("-")}_${puzzle.clubs.map((club) => club.id).join("-")}`
}

// The club with the most apps, per player.
export function esleAnswer(puzzle: EslePuzzle): number[] {
  return puzzle.players.map((player) => {
    const best = player.apps.indexOf(Math.max(...player.apps))
    return puzzle.clubs[best].id
  })
}

export function esleMarks(puzzle: EslePuzzle, pairs: Array<number | null>): boolean[] {
  const answer = esleAnswer(puzzle)
  return answer.map((club, index) => pairs[index] === club)
}

// Players paired right on the last try; they can't change.
export function esleLocked(puzzle: EslePuzzle, state: EsleState): boolean[] {
  const last = state.tries.at(-1)
  return last ? esleMarks(puzzle, last) : puzzle.players.map(() => false)
}

export function esleSolved(puzzle: EslePuzzle, state: EsleState): boolean {
  return esleLocked(puzzle, state).every(Boolean)
}

export function esleFinished(puzzle: EslePuzzle, state: EsleState): boolean {
  return esleSolved(puzzle, state) || state.tries.length >= ESLE_TRIES
}

// Stored pairs, with unknown or repeated clubs dropped.
export function eslePairs(puzzle: EslePuzzle, state: EsleState): Array<number | null> {
  const seen = new Set<number>()
  return puzzle.players.map((_, index) => {
    const club = state.pairs[index]
    if (typeof club !== "number" || seen.has(club) || !puzzle.clubs.some((entry) => entry.id === club)) return null
    seen.add(club)
    return club
  })
}

// Pairs player with club; the club leaves any other player.
export function eslePair(puzzle: EslePuzzle, state: EsleState, player: number, club: number): EsleState {
  const locked = esleLocked(puzzle, state)
  const pairs = eslePairs(puzzle, state)
  const holder = pairs.indexOf(club)
  if (esleFinished(puzzle, state) || locked[player] || pairs[player] === undefined) return state
  if (!puzzle.clubs.some((entry) => entry.id === club) || (holder >= 0 && locked[holder])) return state
  if (holder >= 0) pairs[holder] = null
  pairs[player] = club
  return { ...state, pairs }
}

// All paired and changed since the last try.
export function esleCanSubmit(puzzle: EslePuzzle, state: EsleState): boolean {
  if (esleFinished(puzzle, state)) return false
  const pairs = eslePairs(puzzle, state)
  const last = state.tries.at(-1)
  return pairs.every((club) => club !== null) && (!last || pairs.some((club, index) => club !== last[index]))
}

export function esleSubmit(puzzle: EslePuzzle, state: EsleState): EsleState {
  if (!esleCanSubmit(puzzle, state)) return state
  const pairs = eslePairs(puzzle, state) as number[]
  return { pairs, tries: [...state.tries, pairs] }
}

export function esleScore(puzzle: EslePuzzle, state: EsleState): number {
  return esleSolved(puzzle, state) ? ESLE_TRIES + 1 - state.tries.length : 0
}

export function esleShareText(puzzle: EslePuzzle, state: EsleState, number: number, url: string): string {
  const result = esleSolved(puzzle, state) ? state.tries.length : "X"
  const rows = state.tries.map((pairs) => esleMarks(puzzle, pairs).map((correct) => (correct ? "🟩" : "⬜")).join(""))
  return [`Eşle #${number}`, `${result}/${ESLE_TRIES}`, ...rows, url].join("\n")
}
