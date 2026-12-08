import { foldName } from "@/lib/games/normalize"
import type { AlfabePuzzle } from "@/lib/games/types"

export const ALFABE_LETTERS = 10
export const ALFABE_LIVES = 3

export type AlfabeCell = { player: number; name: string } | null

export type AlfabeState = { cells: AlfabeCell[]; wrong: number; stopped: boolean }

// "letter": neither his first name nor his surname starts with the letter. "club": he never played for the club.
export type AlfabeResult = "correct" | "letter" | "club" | "duplicate" | "filled" | "over"

const words = (name: string) => name.trim().split(/\s+/).filter((word) => !/^jr\.?$/i.test(word))
const initial = (word: string) => foldName(word).replace(/[^A-Z]/g, "").charAt(0)

// First letter of the last word, folded to A–Z: Alex → A, Arda Turan → T, Robin van Persie → P, Selçuk İnan → I.
export function surnameLetter(name: string): string {
  return initial(words(name).at(-1) ?? "")
}

// Letters a player counts for: his first name's and his surname's. Arda Turan → A, T.
export function nameLetters(name: string): string[] {
  const list = words(name)
  return [...new Set([initial(list[0] ?? ""), initial(list.at(-1) ?? "")].filter(Boolean))]
}

export function alfabeInitialState(): AlfabeState {
  return { cells: Array.from({ length: ALFABE_LETTERS }, () => null), wrong: 0, stopped: false }
}

export function alfabePuzzleId(puzzle: AlfabePuzzle): string {
  return `${puzzle.club.id}-${puzzle.letters.map((entry) => entry.letter).join("")}`
}

export function alfabeFilled(state: AlfabeState): number {
  return state.cells.filter(Boolean).length
}

export function alfabeFinished(state: AlfabeState): boolean {
  return state.stopped || state.wrong >= ALFABE_LIVES || alfabeFilled(state) === ALFABE_LETTERS
}

export function alfabeGuess(
  puzzle: AlfabePuzzle,
  state: AlfabeState,
  index: number,
  player: { id: number; name: string }
): { state: AlfabeState; result: AlfabeResult } {
  if (alfabeFinished(state)) return { state, result: "over" }
  if (state.cells[index]) return { state, result: "filled" }
  if (state.cells.some((cell) => cell?.player === player.id)) return { state, result: "duplicate" }

  const entry = puzzle.letters[index]
  if (entry.ids.includes(player.id)) {
    const cells = [...state.cells]
    cells[index] = { player: player.id, name: player.name }
    return { state: { ...state, cells }, result: "correct" }
  }
  const result = nameLetters(player.name).includes(entry.letter) ? "club" : "letter"
  return { state: { ...state, wrong: state.wrong + 1 }, result }
}

export function alfabeStop(state: AlfabeState): AlfabeState {
  if (alfabeFinished(state) || alfabeFilled(state) + state.wrong === 0) return state
  return { ...state, stopped: true }
}

export function alfabeShareText(state: AlfabeState, number: number, url: string): string {
  const row = state.cells.map((cell) => (cell ? "🟩" : "⬜")).join("")
  return [`Alfabe #${number}`, `${alfabeFilled(state)}/${ALFABE_LETTERS}`, row, url].join("\n")
}
