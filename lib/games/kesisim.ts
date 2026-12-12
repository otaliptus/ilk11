import type { KesisimPuzzle } from "@/lib/games/types"

export const KESISIM_GUESSES = 12
export const KESISIM_TARGET = 9

export type KesisimCell = { player: number; name: string } | null

export type KesisimState = {
  cells: KesisimCell[]
  used: number
  missedPlayerIds?: number[]
  done?: boolean
}

export type KesisimResult = "correct" | "wrong" | "duplicate" | "filled" | "over"

export function kesisimInitialState(): KesisimState {
  return { cells: Array.from({ length: KESISIM_TARGET }, () => null), used: 0 }
}

export function kesisimPuzzleId(puzzle: KesisimPuzzle): string {
  return [...puzzle.rows, ...puzzle.cols].map((club) => club.id).join("-")
}

export function kesisimFilled(state: KesisimState): number {
  return state.cells.filter(Boolean).length
}

export function kesisimFinished(state: KesisimState): boolean {
  return state.used >= KESISIM_GUESSES || kesisimFilled(state) === KESISIM_TARGET || Boolean(state.done)
}

export function kesisimGiveUp(state: KesisimState): KesisimState {
  return { ...state, done: true }
}

export function kesisimGuess(
  puzzle: KesisimPuzzle,
  state: KesisimState,
  cell: number,
  player: { id: number; name: string }
): { state: KesisimState; result: KesisimResult } {
  if (kesisimFinished(state)) return { state, result: "over" }
  if (state.cells[cell]) return { state, result: "filled" }
  if (state.cells.some((entry) => entry?.player === player.id) || state.missedPlayerIds?.includes(player.id)) {
    return { state, result: "duplicate" }
  }

  const used = state.used + 1
  if (!puzzle.answers[cell]?.includes(player.id)) {
    const missedPlayerIds = [...(state.missedPlayerIds ?? []), player.id]
    return { state: { ...state, used, missedPlayerIds }, result: "wrong" }
  }
  const cells = [...state.cells]
  cells[cell] = { player: player.id, name: player.name }
  return { state: { ...state, cells, used }, result: "correct" }
}

export function kesisimShareText(state: KesisimState, number: number, url: string): string {
  const rows = [0, 1, 2].map((row) =>
    [0, 1, 2].map((col) => (state.cells[row * 3 + col] ? "🟩" : "⬜")).join("")
  )
  return [`Kesişim #${number}`, `${kesisimFilled(state)}/${KESISIM_TARGET}`, ...rows, url].join("\n")
}
