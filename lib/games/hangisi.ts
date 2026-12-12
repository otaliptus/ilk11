import type { HangisiPuzzle, HangisiRound } from "@/lib/games/types"
import { hash32 } from "@/lib/games/rng"

export type HangisiSideKey = "a" | "b"

export type HangisiState = { picks: HangisiSideKey[] }

export function hangisiInitialState(): HangisiState {
  return { picks: [] }
}

export function hangisiPuzzleId(puzzle: HangisiPuzzle): string {
  return hash32(puzzle.rounds.map((round) => `${round.metric}:${round.a.player}:${round.b.player}`).join("|")).toString(36)
}

export function hangisiIsCorrect(round: HangisiRound, side: HangisiSideKey): boolean {
  // Refreshed career totals can turn a scheduled pairing into a draw.
  return round[side].value >= round[side === "a" ? "b" : "a"].value
}

export function hangisiFinished(puzzle: HangisiPuzzle, state: HangisiState): boolean {
  return state.picks.length >= puzzle.rounds.length
}

export function hangisiPick(puzzle: HangisiPuzzle, state: HangisiState, side: HangisiSideKey): HangisiState {
  if (hangisiFinished(puzzle, state)) return state
  return { picks: [...state.picks, side] }
}

export function hangisiScore(puzzle: HangisiPuzzle, state: HangisiState): number {
  return state.picks.filter((pick, index) => hangisiIsCorrect(puzzle.rounds[index], pick)).length
}

export function hangisiShareText(puzzle: HangisiPuzzle, state: HangisiState, number: number, url: string): string {
  const marks = state.picks.map((pick, index) => (hangisiIsCorrect(puzzle.rounds[index], pick) ? "🟩" : "🟥")).join("")
  return [`Hangisi #${number}`, `${hangisiScore(puzzle, state)}/${puzzle.rounds.length}`, marks, url].join("\n")
}
