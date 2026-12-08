import type { SiralaPuzzle } from "@/lib/games/types"

export const SIRALA_TRIES = 4

// order: club ids top to bottom, empty until the first swap (alphabetical). tries: submitted orders.
export type SiralaState = { order: number[]; tries: number[][] }

export function siralaInitialState(): SiralaState {
  return { order: [], tries: [] }
}

export function siralaPuzzleId(puzzle: SiralaPuzzle): string {
  return `${puzzle.season}-${puzzle.clubs.map((club) => club.id).join("-")}`
}

export function siralaSeasonLabel(season: number): string {
  return `${season}/${String(season + 1).slice(-2)}`
}

export function siralaAnswer(puzzle: SiralaPuzzle): number[] {
  return [...puzzle.clubs].sort((a, b) => a.pos - b.pos).map((club) => club.id)
}

export function siralaOrder(puzzle: SiralaPuzzle, state: SiralaState): number[] {
  const ids = puzzle.clubs.map((club) => club.id)
  const valid = state.order.length === ids.length && ids.every((id) => state.order.includes(id))
  return valid ? state.order : ids
}

export function siralaMarks(puzzle: SiralaPuzzle, order: number[]): boolean[] {
  const answer = siralaAnswer(puzzle)
  return order.map((id, index) => id === answer[index])
}

// Slots that were right on the last try; they can't move.
export function siralaLocked(puzzle: SiralaPuzzle, state: SiralaState): boolean[] {
  const last = state.tries.at(-1)
  return last ? siralaMarks(puzzle, last) : puzzle.clubs.map(() => false)
}

export function siralaSolved(puzzle: SiralaPuzzle, state: SiralaState): boolean {
  return siralaLocked(puzzle, state).every(Boolean)
}

export function siralaFinished(puzzle: SiralaPuzzle, state: SiralaState): boolean {
  return siralaSolved(puzzle, state) || state.tries.length >= SIRALA_TRIES
}

export function siralaSwap(puzzle: SiralaPuzzle, state: SiralaState, a: number, b: number): SiralaState {
  const locked = siralaLocked(puzzle, state)
  if (siralaFinished(puzzle, state) || a === b || locked[a] || locked[b]) return state
  const order = [...siralaOrder(puzzle, state)]
  if (order[a] === undefined || order[b] === undefined) return state
  ;[order[a], order[b]] = [order[b], order[a]]
  return { ...state, order }
}

// False before a change since the last try.
export function siralaCanSubmit(puzzle: SiralaPuzzle, state: SiralaState): boolean {
  if (siralaFinished(puzzle, state)) return false
  const last = state.tries.at(-1)
  return !last || siralaOrder(puzzle, state).some((id, index) => id !== last[index])
}

export function siralaSubmit(puzzle: SiralaPuzzle, state: SiralaState): SiralaState {
  if (!siralaCanSubmit(puzzle, state)) return state
  const order = siralaOrder(puzzle, state)
  return { order, tries: [...state.tries, order] }
}

export function siralaScore(puzzle: SiralaPuzzle, state: SiralaState): number {
  return siralaSolved(puzzle, state) ? SIRALA_TRIES + 1 - state.tries.length : 0
}

export function siralaShareText(puzzle: SiralaPuzzle, state: SiralaState, number: number, url: string): string {
  const result = siralaSolved(puzzle, state) ? state.tries.length : "X"
  const rows = state.tries.map((order) => siralaMarks(puzzle, order).map((correct) => (correct ? "🟩" : "⬜")).join(""))
  return [`Sırala #${number}`, `${result}/${SIRALA_TRIES}`, ...rows, url].join("\n")
}
