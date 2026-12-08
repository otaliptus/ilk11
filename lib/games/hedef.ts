import type { HedefPuzzle, HedefStat } from "@/lib/games/types"

export const HEDEF_PICKS = 3
export const HEDEF_FIRST_SEASON = 2000
export const HEDEF_LAST_SEASON = 2025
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

export function hedefBust(puzzle: HedefPuzzle, state: HedefState): boolean {
  return hedefTotal(puzzle, state) > puzzle.target
}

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

export function hedefScore(puzzle: HedefPuzzle, state: HedefState): number {
  const total = hedefTotal(puzzle, state)
  return total > puzzle.target ? 0 : Math.floor((100 * total) / puzzle.target)
}

// Ten squares: one per full tenth of the target, all red on a bust.
export function hedefBar(puzzle: HedefPuzzle, state: HedefState): string {
  if (hedefBust(puzzle, state)) return "🟥".repeat(10)
  const filled = Math.floor((10 * hedefTotal(puzzle, state)) / puzzle.target)
  return "🟩".repeat(filled) + "⬜".repeat(10 - filled)
}

export function hedefShareText(puzzle: HedefPuzzle, state: HedefState, number: number, url: string): string {
  return [`Hedef #${number}`, `${hedefTotal(puzzle, state)}/${puzzle.target}`, hedefBar(puzzle, state), url].join("\n")
}
