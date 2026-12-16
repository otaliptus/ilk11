export type NewGameKey = "kesisim" | "kariyer" | "hangisi" | "hoca" | "kopru" | "fazlalik" | "kac" | "hedef" | "bulmaca" | "kim" | "alfabe"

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

export type HocaEntry = {
  match: number
  team: ClubRef
  opponent: ClubRef
  home: boolean
  date: string
  season: number
  formation: string
  // games.csv order: goalkeeper first, then each formation row
  players: Array<{ number: number; country: string }>
  coach: { id: number; name: string }
}

export type HocaPuzzle = Omit<HocaEntry, "players"> & {
  players: Array<HocaEntry["players"][number] & { name: string }>
}

export type KopruPlayer = { id: number; name: string }

export type KopruPuzzle = {
  a: KopruPlayer
  b: KopruPlayer
  // One shortest route from a to b, without a and b.
  route: KopruPlayer[]
}

export type FazlalikRound = {
  // Shuffled: three were teammates at club, odd never played there.
  players: KopruPlayer[]
  odd: number
  club: ClubRef
  // Every season the three played for club.
  seasons: number[]
  // A season all three appeared for the club, and the odd one's club that season.
  season: number
  oddClub: ClubRef
}

export type FazlalikPuzzle = { rounds: FazlalikRound[] }

// id starts with the kind: club, player, career, season, transfer, derby, shared or coach
export type KacQuestion = { id: string; text: string; detail: string; answer: number; unit: string }

export type KacPuzzle = { questions: KacQuestion[] }

export type HedefStat = "goals" | "apps" | "assists"

export type HedefPlayer = { id: number; name: string; value: number }

export type HedefPuzzle = {
  club: ClubRef
  stat: HedefStat
  target: number
  // Player id -> total for the club, for every player above 0.
  values: Record<string, number>
  top: HedefPlayer[]
  // One exact hit.
  combo: HedefPlayer[]
}

// answer: Turkish capitals, one per cell (ŞÜKÜR). row, col: the first cell, from 0. name: the player's full name.
export type BulmacaWord = {
  row: number
  col: number
  dir: "across" | "down"
  answer: string
  clue: string
  player: number
  name: string
}

// Words in clue order. Crossing cells hold the same letter in both words.
export type BulmacaPuzzle = { rows: number; cols: number; words: BulmacaWord[] }


// Süper Lig since 1985/86. group: index of KIM_GROUPS. clubs: in career order, named as in the player's last season there.
export type KimPuzzle = {
  player: number
  name: string
  first: number
  last: number
  goals: number
  apps: number
  nat: string
  group: number
  clubs: ClubRef[]
}


export type AlfabeLetter = {
  letter: string
  // Every player with a Süper Lig or Turkish Cup appearance for the club with a matching name initial.
  ids: number[]
  // Up to 3 with 30+ apps or 10+ goals for the club, most apps first.
  examples: KopruPlayer[]
}

// Letters in A–Z order.
export type AlfabePuzzle = { club: ClubRef; letters: AlfabeLetter[] }


export type PuzzleByGame = {
  kesisim: KesisimPuzzle
  kariyer: KariyerPuzzle
  hangisi: HangisiPuzzle
  hoca: HocaPuzzle
  kopru: KopruPuzzle
  fazlalik: FazlalikPuzzle
  kac: KacPuzzle
  hedef: HedefPuzzle
  bulmaca: BulmacaPuzzle
  kim: KimPuzzle
  alfabe: AlfabePuzzle
}

export type DailyPuzzle<G extends NewGameKey> = {
  game: G
  dateKey: string
  number: number
  puzzle: PuzzleByGame[G]
}

// [id, name], [id, name, hint], or [id, name, hint, alias]: a row found by another name that shows `name`.
export type PlayerIndexRow = [number, string, string?, string?]
export type RankedPlayerRow = [id: number, name: string, order: number, hint?: string]
