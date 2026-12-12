import { foldName } from "@/lib/games/normalize"
import type { AlfabePuzzle } from "@/lib/games/types"

export const ALFABE_LETTERS = 10
export const ALFABE_SECONDS = 120

export type AlfabeCell = { player: number; name: string } | null

// startedAt: ms timestamp of Başla; the clock keeps running across reloads unless untimed is enabled.
export type AlfabeState = {
  cells: AlfabeCell[]
  wrong: number
  stopped: boolean
  startedAt?: number
  untimed?: boolean
}

// "letter": neither his first name nor his surname starts with the letter. "club": he never played for the club.
export type AlfabeResult = "correct" | "letter" | "club" | "duplicate" | "filled" | "over"

const words = (name: string) => name.trim().split(/\s+/).filter((word) => !/^jr\.?$/i.test(word))
const initial = (word: string) => foldName(word).replace(/[^A-Z]/g, "").charAt(0)

// First letter of the last word, folded to A–Z: Alex → A, Arda Turan → T, Robin van Persie → P, Selçuk İnan → I.
export function surnameLetter(name: string): string {
  return initial(words(name).at(-1) ?? "")
}

const PARTICLES = new Set(["al", "ben", "bin", "da", "das", "de", "del", "della", "den", "der", "di", "do", "dos", "du", "el", "la", "le", "ter", "van", "von"])

// Letters a player counts for: his first name, surname and middle names, but not a van, de, da... in the middle.
// Arda Turan → A, T. İrfan Can Kahveci → I, C, K. Robin van Persie → R, P. Ben Rienstra → B, R.
export function nameLetters(name: string): string[] {
  const list = words(name).filter(
    (word, index, all) => index === 0 || index === all.length - 1 || !PARTICLES.has(word.toLowerCase())
  )
  return [...new Set(list.map(initial).filter(Boolean))]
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

export function alfabeStart(state: AlfabeState, now: number, options?: { untimed?: boolean }): AlfabeState {
  if (state.startedAt) return state
  return options?.untimed ? { ...state, startedAt: now, untimed: true } : { ...state, startedAt: now }
}

export function alfabeSecondsLeft(state: AlfabeState, now: number): number {
  if (!state.startedAt) return ALFABE_SECONDS
  return Math.max(0, ALFABE_SECONDS - Math.floor((now - state.startedAt) / 1000))
}

export function alfabeFinished(state: AlfabeState, now: number): boolean {
  if (state.stopped || alfabeFilled(state) === ALFABE_LETTERS) return true
  if (state.untimed) return false
  return Boolean(state.startedAt) && alfabeSecondsLeft(state, now) === 0
}

export function alfabeDisableTimer(state: AlfabeState, now: number): AlfabeState {
  if (!state.startedAt || state.untimed || alfabeFinished(state, now)) return state
  return { ...state, untimed: true }
}

export function alfabeGuess(
  puzzle: AlfabePuzzle,
  state: AlfabeState,
  index: number,
  player: { id: number; name: string },
  now: number
): { state: AlfabeState; result: AlfabeResult } {
  if (!state.startedAt || alfabeFinished(state, now)) return { state, result: "over" }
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

export function alfabeStop(state: AlfabeState, now: number): AlfabeState {
  if (!state.startedAt || alfabeFinished(state, now)) return state
  return { ...state, stopped: true }
}

export function alfabeShareText(state: AlfabeState, number: number, url: string): string {
  const row = state.cells.map((cell) => (cell ? "🟩" : "⬜")).join("")
  const header = state.untimed ? `Alfabe #${number} (Süresiz)` : `Alfabe #${number}`
  return [header, `${alfabeFilled(state)}/${ALFABE_LETTERS}`, row, url].join("\n")
}
