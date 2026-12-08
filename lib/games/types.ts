export type NewGameKey = "kesisim" | "kariyer" | "hangisi"

export type ClubRef = { id: number; name: string }

export type KesisimPuzzle = {
  rows: ClubRef[]
  cols: ClubRef[]
  // answers[row * 3 + col] = player ids valid for that cell
  answers: number[][]
}

export type KariyerRow = { from: number; to: number; club: string; apps: number; goals: number }

// Seasons between two Süper Lig rows, with where the player was: "Yurt dışı", "Alt lig", "Sakat", ...
export type KariyerGap = { from: number; to: number; reason: string }

export type KariyerPuzzle = {
  player: number
  name: string
  rows: KariyerRow[]
  gaps?: KariyerGap[]
  position: string
  nationality: string
}

export type HangisiSide = { player: number; name: string; detail: string; value: number }

export type HangisiRound = { metric: string; a: HangisiSide; b: HangisiSide }

export type HangisiPuzzle = { rounds: HangisiRound[] }

export type PuzzleByGame = {
  kesisim: KesisimPuzzle
  kariyer: KariyerPuzzle
  hangisi: HangisiPuzzle
}

export type DailyPuzzle<G extends NewGameKey> = {
  game: G
  dateKey: string
  number: number
  puzzle: PuzzleByGame[G]
}

// [id, name, hint]
export type PlayerIndexRow = [number, string, string]
