import type { KacPuzzle } from "@/lib/games/types"
import { hash32 } from "@/lib/games/rng"

export type KacState = { guesses: number[] }

// 2 points, 1 point or none.
export type KacMark = 0 | 1 | 2

export const KAC_MARKS = ["🟥", "🟨", "🟩"] as const

export function kacInitialState(): KacState {
  return { guesses: [] }
}

export function kacPuzzleId(puzzle: KacPuzzle): string {
  return hash32(puzzle.questions.map((question) => question.id).join("|")).toString(36)
}

// Within 5% (at least ±1) is 2, within 15% (at least ±2) is 1.
export function kacMark(answer: number, guess: number): KacMark {
  const diff = Math.abs(guess - answer)
  if (diff <= 1 || diff * 100 <= answer * 5) return 2
  if (diff <= 2 || diff * 100 <= answer * 15) return 1
  return 0
}

export function kacFinished(puzzle: KacPuzzle, state: KacState): boolean {
  return state.guesses.length >= puzzle.questions.length
}

export function kacGuess(puzzle: KacPuzzle, state: KacState, guess: number): KacState {
  if (kacFinished(puzzle, state) || !Number.isInteger(guess) || guess < 0) return state
  return { guesses: [...state.guesses, guess] }
}

export function kacMarks(puzzle: KacPuzzle, state: KacState): KacMark[] {
  return state.guesses.map((guess, index) => kacMark(puzzle.questions[index].answer, guess))
}

export function kacScore(puzzle: KacPuzzle, state: KacState): number {
  return kacMarks(puzzle, state).reduce<number>((sum, mark) => sum + mark, 0)
}

export function kacShareText(puzzle: KacPuzzle, state: KacState, number: number, url: string): string {
  const marks = kacMarks(puzzle, state)
    .map((mark) => KAC_MARKS[mark])
    .join("")
  return [`Kaç #${number}`, `${kacScore(puzzle, state)}/${puzzle.questions.length * 2}`, marks, url].join("\n")
}
