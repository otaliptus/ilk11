export type NewGameKey = "kesisim" | "kariyer" | "hangisi" | "hoca" | "kopru" | "fazlalik" | "sirala" | "kac" | "hedef" | "esle" | "kim" | "alfabe" | "hafta"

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

export type HocaPuzzle = {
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
  // A season all three had 15+ apps for club, and the odd one's club that season.
  season: number
  oddClub: ClubRef
}

export type FazlalikPuzzle = { rounds: FazlalikRound[] }

export type SiralaClub = { id: number; name: string; pos: number; pts: number }

// Clubs in alphabetical order; pos and pts are from the season's final table.
export type SiralaPuzzle = { season: number; clubs: SiralaClub[] }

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

// apps[i]: Süper Lig apps at clubs[i], 2000/01–2025/26.
export type EslePlayer = { id: number; name: string; apps: number[] }

// Clubs in alphabetical order, with today's names.
export type EslePuzzle = { players: EslePlayer[]; clubs: ClubRef[] }


// Süper Lig 2000/01–2025/26. group: index of KIM_GROUPS. clubs: in career order, named as in the player's last season there.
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
  // Every player with a Süper Lig app for the club whose surname starts with letter.
  ids: number[]
  // Up to 3 with 30+ apps or 10+ goals for the club, most apps first.
  examples: KopruPlayer[]
}

// Letters in A–Z order.
export type AlfabePuzzle = { club: ClubRef; letters: AlfabeLetter[] }

// pos: league position going into the round; none in round 1.
export type HaftaTeam = { id: number; name: string; pos?: number }

export type HaftaMatch = { date: string; home: HaftaTeam; away: HaftaTeam; hg: number; ag: number }

// Every match of one round, by date.
export type HaftaPuzzle = { season: number; round: number; matches: HaftaMatch[] }

export type PuzzleByGame = {
  kesisim: KesisimPuzzle
  kariyer: KariyerPuzzle
  hangisi: HangisiPuzzle
  hoca: HocaPuzzle
  kopru: KopruPuzzle
  fazlalik: FazlalikPuzzle
  sirala: SiralaPuzzle
  kac: KacPuzzle
  hedef: HedefPuzzle
  esle: EslePuzzle
  kim: KimPuzzle
  alfabe: AlfabePuzzle
  hafta: HaftaPuzzle
}

export type DailyPuzzle<G extends NewGameKey> = {
  game: G
  dateKey: string
  number: number
  puzzle: PuzzleByGame[G]
}

// [id, name, hint]
export type PlayerIndexRow = [number, string, string]
