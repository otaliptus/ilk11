import { STATS_SEASON } from "@/lib/games/season"
import type { HedefPuzzle, HedefStat } from "@/lib/games/types"

export const HEDEF_PICKS = 3
export const HEDEF_FIRST_SEASON = 1985
export const HEDEF_LAST_SEASON = STATS_SEASON
export const HEDEF_STATS: HedefStat[] = ["goals", "apps", "assists"]

export const HEDEF_STAT_LABELS: Record<HedefStat, string> = {
  goals: "Süper Lig golü",
  apps: "Süper Lig maçı",
  assists: "Süper Lig asisti",
}

export type HedefPick = { player: number; name: string }

export type HedefState = { picks: HedefPick[]; stopped: boolean }

export type HedefResult = "ok" | "duplicate" | "over"

export function hedefInitialState(): HedefState {
  return { picks: [], stopped: false }
}

export function hedefPuzzleId(puzzle: HedefPuzzle): string {
  return `${puzzle.club.id}-${puzzle.stat}-${puzzle.target}`
}

export function hedefValue(puzzle: HedefPuzzle, player: number): number {
  return puzzle.values[player] ?? 0
}

export function hedefTotal(puzzle: HedefPuzzle, state: HedefState): number {
  return state.picks.reduce((sum, pick) => sum + hedefValue(puzzle, pick.player), 0)
}

export function hedefOver(puzzle: HedefPuzzle, state: HedefState): boolean {
  return hedefTotal(puzzle, state) > puzzle.target
}

// Reaching or passing the target ends the game: another pick can only add.
export function hedefFinished(puzzle: HedefPuzzle, state: HedefState): boolean {
  return state.stopped || state.picks.length >= HEDEF_PICKS || hedefTotal(puzzle, state) >= puzzle.target
}

export function hedefPick(
  puzzle: HedefPuzzle,
  state: HedefState,
  pick: HedefPick
): { state: HedefState; result: HedefResult } {
  if (hedefFinished(puzzle, state)) return { state, result: "over" }
  if (state.picks.some((entry) => entry.player === pick.player)) return { state, result: "duplicate" }
  return { state: { ...state, picks: [...state.picks, pick] }, result: "ok" }
}

export function hedefStop(puzzle: HedefPuzzle, state: HedefState): HedefState {
  if (hedefFinished(puzzle, state) || state.picks.length === 0) return state
  return { ...state, stopped: true }
}

// 100 for an exact hit, one point less for each percent off the target, above or below.
export function hedefScore(puzzle: HedefPuzzle, state: HedefState): number {
  const off = Math.abs(hedefTotal(puzzle, state) - puzzle.target)
  return Math.max(0, Math.floor(100 - (100 * off) / puzzle.target))
}

// Ten squares: one per full ten points of score.
export function hedefBar(puzzle: HedefPuzzle, state: HedefState): string {
  const filled = Math.floor(hedefScore(puzzle, state) / 10)
  return "🟩".repeat(filled) + "⬜".repeat(10 - filled)
}

export function hedefShareText(puzzle: HedefPuzzle, state: HedefState, number: number, url: string): string {
  return [`Hedef #${number}`, `${hedefTotal(puzzle, state)}/${puzzle.target}`, hedefBar(puzzle, state), url].join("\n")
}
