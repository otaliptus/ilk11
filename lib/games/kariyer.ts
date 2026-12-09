import type { KariyerPuzzle } from "@/lib/games/types"

export const KARIYER_GUESSES = 6

export type KariyerGuess = { player: number; name: string }

export type KariyerState = { guesses: KariyerGuess[]; done?: boolean }

export type KariyerResult = "correct" | "wrong" | "duplicate" | "over"

export function kariyerInitialState(): KariyerState {
  return { guesses: [] }
}

export function kariyerPuzzleId(puzzle: KariyerPuzzle): string {
  return String(puzzle.player)
}

export function kariyerSolved(puzzle: KariyerPuzzle, state: KariyerState): boolean {
  return state.guesses.some((guess) => guess.player === puzzle.player)
}

export function kariyerFinished(puzzle: KariyerPuzzle, state: KariyerState): boolean {
  return kariyerSolved(puzzle, state) || state.guesses.length >= KARIYER_GUESSES || Boolean(state.done)
}

export function kariyerGiveUp(state: KariyerState): KariyerState {
  return { ...state, done: true }
}

// Clues: one per career row, then position, then nationality.
export function kariyerClueCount(puzzle: KariyerPuzzle): number {
  return puzzle.rows.length + 2
}

export function kariyerRevealed(puzzle: KariyerPuzzle, state: KariyerState): number {
  if (kariyerFinished(puzzle, state)) return kariyerClueCount(puzzle)
  return Math.min(kariyerClueCount(puzzle), 1 + state.guesses.length)
}

export function kariyerGuess(
  puzzle: KariyerPuzzle,
  state: KariyerState,
  guess: KariyerGuess
): { state: KariyerState; result: KariyerResult } {
  if (kariyerFinished(puzzle, state)) return { state, result: "over" }
  if (state.guesses.some((entry) => entry.player === guess.player)) return { state, result: "duplicate" }
  const next = { guesses: [...state.guesses, guess] }
  return { state: next, result: guess.player === puzzle.player ? "correct" : "wrong" }
}

export function kariyerScore(puzzle: KariyerPuzzle, state: KariyerState): number {
  return kariyerSolved(puzzle, state) ? KARIYER_GUESSES + 1 - state.guesses.length : 0
}

export function kariyerShareText(puzzle: KariyerPuzzle, state: KariyerState, number: number, url: string): string {
  const solved = kariyerSolved(puzzle, state)
  const squares = state.guesses.map((guess) => (guess.player === puzzle.player ? "🟩" : "🟥")).join("")
  return [`Kariyer #${number}`, `${solved ? state.guesses.length : "X"}/${KARIYER_GUESSES}`, squares, url].join("\n")
}
