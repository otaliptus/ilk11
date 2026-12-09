import { foldName } from "@/lib/games/normalize"
import type { BulmacaPuzzle, BulmacaWord } from "@/lib/games/types"

export const BULMACA_WORDS = 8
export const BULMACA_MAX_SIZE = 8

// A–Z for one letter, "" for anything else: Ş → S, İ → I, ı → I.
export function foldLetter(letter: string): string {
  const folded = foldName(letter)
  return /^[A-Z]$/.test(folded) ? folded : ""
}

export function foldAnswer(answer: string): string {
  return [...answer].map(foldLetter).join("")
}

// Cell index r * cols + c for each letter of the word.
export function wordCells(puzzle: Pick<BulmacaPuzzle, "cols">, word: BulmacaWord): number[] {
  return [...word.answer].map((_, index) =>
    word.dir === "across" ? word.row * puzzle.cols + word.col + index : (word.row + index) * puzzle.cols + word.col
  )
}

// Cell index -> the letter (A–Z) and the across / down word through it.
export type BulmacaCell = { letter: string; across?: number; down?: number }

export function bulmacaCells(puzzle: BulmacaPuzzle): Map<number, BulmacaCell> {
  const cells = new Map<number, BulmacaCell>()
  puzzle.words.forEach((word, index) => {
    const letters = [...foldAnswer(word.answer)]
    wordCells(puzzle, word).forEach((cell, at) => {
      const entry = cells.get(cell) ?? { letter: letters[at] }
      entry[word.dir] = index
      cells.set(cell, entry)
    })
  })
  return cells
}

// Clue numbers: cells that start a word, numbered in reading order.
export function bulmacaNumbers(puzzle: BulmacaPuzzle): number[] {
  const starts = [...new Set(puzzle.words.map((word) => word.row * puzzle.cols + word.col))].sort((a, b) => a - b)
  return puzzle.words.map((word) => starts.indexOf(word.row * puzzle.cols + word.col) + 1)
}

// letters: cell index -> typed letter. solved: word indices in the order they were solved.
// revealed: Bitir was pressed; words solved after that do not count.
export type BulmacaState = { letters: Record<string, string>; solved: number[]; revealed: boolean }

export function bulmacaInitialState(): BulmacaState {
  return { letters: {}, solved: [], revealed: false }
}

export function bulmacaPuzzleId(puzzle: BulmacaPuzzle): string {
  return puzzle.words.map((word) => foldAnswer(word.answer)).join("-")
}

export function bulmacaFinished(puzzle: BulmacaPuzzle, state: BulmacaState): boolean {
  return state.revealed || state.solved.length === puzzle.words.length
}

export function bulmacaScore(state: BulmacaState): number {
  return state.solved.length
}

// Cells of solved words; they cannot be changed.
export function bulmacaLocked(puzzle: BulmacaPuzzle, state: BulmacaState): Set<number> {
  return new Set(state.solved.flatMap((index) => wordCells(puzzle, puzzle.words[index])))
}

function withSolved(puzzle: BulmacaPuzzle, state: BulmacaState, letters: Record<string, string>): BulmacaState {
  const solved = [...state.solved]
  puzzle.words.forEach((word, index) => {
    if (solved.includes(index)) return
    const target = foldAnswer(word.answer)
    const typed = wordCells(puzzle, word).map((cell) => foldLetter(letters[cell] ?? "")).join("")
    if (typed === target) solved.push(index)
  })
  return { ...state, letters, solved }
}

// Types a letter into a cell as A–Z (Ş → S). Anything that does not fold to one A–Z letter is ignored.
export function bulmacaType(puzzle: BulmacaPuzzle, state: BulmacaState, cell: number, letter: string): BulmacaState {
  if (bulmacaFinished(puzzle, state) || bulmacaLocked(puzzle, state).has(cell)) return state
  if (!bulmacaCells(puzzle).has(cell) || !foldLetter(letter)) return state
  return withSolved(puzzle, state, { ...state.letters, [cell]: foldLetter(letter) })
}

export function bulmacaErase(puzzle: BulmacaPuzzle, state: BulmacaState, cell: number): BulmacaState {
  if (bulmacaFinished(puzzle, state) || bulmacaLocked(puzzle, state).has(cell) || !state.letters[cell]) return state
  const letters = { ...state.letters }
  delete letters[cell]
  return { ...state, letters }
}

export function bulmacaReveal(puzzle: BulmacaPuzzle, state: BulmacaState): BulmacaState {
  return bulmacaFinished(puzzle, state) ? state : { ...state, revealed: true }
}

// What a cell shows, A–Z only: the answer's letter once a word through it is solved or the grid is revealed, else
// what was typed.
export function bulmacaShown(cells: Map<number, BulmacaCell>, state: BulmacaState, cell: number, locked: Set<number>): string {
  if (state.revealed || locked.has(cell)) return cells.get(cell)?.letter ?? ""
  return foldLetter(state.letters[cell] ?? "")
}

// After Bitir: the letter typed in a cell of an unsolved word matches the answer.
export function bulmacaLetterRight(cells: Map<number, BulmacaCell>, state: BulmacaState, cell: number): boolean {
  const typed = foldLetter(state.letters[cell] ?? "")
  return typed !== "" && typed === cells.get(cell)?.letter
}

export type BulmacaDir = BulmacaWord["dir"]

// The word through a cell, in dir if there is one there, else in the other direction.
export function bulmacaWordAt(cells: Map<number, BulmacaCell>, cell: number, dir: BulmacaDir): { index: number; dir: BulmacaDir } | null {
  const entry = cells.get(cell)
  if (!entry) return null
  const other: BulmacaDir = dir === "across" ? "down" : "across"
  if (entry[dir] !== undefined) return { index: entry[dir]!, dir }
  return entry[other] !== undefined ? { index: entry[other]!, dir: other } : null
}

// The first unlocked cell of the word after (step 1) or before (step -1) cell; null when there is none.
export function bulmacaStep(puzzle: BulmacaPuzzle, index: number, cell: number, step: 1 | -1, locked: Set<number>): number | null {
  const list = wordCells(puzzle, puzzle.words[index])
  for (let at = list.indexOf(cell) + step; at >= 0 && at < list.length; at += step) {
    if (!locked.has(list[at])) return list[at]
  }
  return null
}

// Where to start in a word: its first empty cell, else its first unlocked cell, else its first cell.
export function bulmacaEntryCell(puzzle: BulmacaPuzzle, state: BulmacaState, index: number, locked: Set<number>): number {
  const list = wordCells(puzzle, puzzle.words[index])
  return list.find((cell) => !locked.has(cell) && !state.letters[cell]) ?? list.find((cell) => !locked.has(cell)) ?? list[0]
}

// The next unsolved word after index (-1: from the start), across clues then down clues, wrapping around; null when
// all are solved.
export function bulmacaNextWord(puzzle: BulmacaPuzzle, state: BulmacaState, index: number): number | null {
  const order = [...bulmacaClues(puzzle, "across"), ...bulmacaClues(puzzle, "down")]
  const at = order.indexOf(index)
  for (let step = 1; step <= order.length; step += 1) {
    const next = order[(at + step) % order.length]
    if (!state.solved.includes(next)) return next
  }
  return null
}

// Clue order for the lists: by number, across words first.
export function bulmacaClues(puzzle: BulmacaPuzzle, dir: BulmacaDir): number[] {
  const numbers = bulmacaNumbers(puzzle)
  return puzzle.words
    .map((word, index) => ({ word, index }))
    .filter(({ word }) => word.dir === dir)
    .sort((a, b) => numbers[a.index] - numbers[b.index])
    .map(({ index }) => index)
}

export function bulmacaShareText(puzzle: BulmacaPuzzle, state: BulmacaState, number: number, url: string): string {
  const row = puzzle.words.map((_, index) => (state.solved.includes(index) ? "🟩" : "⬜")).join("")
  return [`Bulmaca #${number}`, `${bulmacaScore(state)}/${puzzle.words.length}`, row, url].join("\n")
}
