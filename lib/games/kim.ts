import { STATS_SEASON } from "@/lib/games/season"
import type { ClubRef, KimPuzzle } from "@/lib/games/types"

export const KIM_GUESSES = 8
// Answers start after KIM_FIRST_SEASON. Guesses count their whole career from KIM_DATA_FROM (1985/86).
export const KIM_FIRST_SEASON = 2000
export const KIM_DATA_FROM = 1985
export const KIM_LAST_SEASON = STATS_SEASON
export const KIM_GROUPS = ["Kaleci", "Defans", "Orta saha", "Forvet"]

// Transfermarkt position to a KIM_GROUPS index.
export function kimGroup(position: string | undefined): number {
  if (position === "Goalkeeper") return 0
  if (/Back|Sweeper|Defender/.test(position ?? "")) return 1
  if (/Midfield/.test(position ?? "")) return 2
  return 3
}

export const KIM_PLAYER_SHARDS = 32

export function kimPlayerShard(id: number): number {
  return Math.abs(id) % KIM_PLAYER_SHARDS
}

// public/data/games/kim-players/meta.json ({ nats }) and <bucket>.json (0..31), all recorded players through
// the latest match. Nationalities are [name, flag file code or ""] and player rows are
// [first season, goals, apps, nationality index, group, last season, ...club ids].
export type KimPlayerMeta = { nats: Array<[string, string]> }
export type KimPlayerShard = Record<string, number[]>
export type KimPlayers = { nats: Array<[string, string]>; players: Record<string, number[]> }

export type KimRow = {
  first: number
  last: number
  goals: number
  apps: number
  nat: string
  flag: string
  group: number
  clubs: number[]
}

export function kimRow(players: KimPlayers, id: number): KimRow | null {
  const row = players.players[id]
  if (!row) return null
  const [first, goals, apps, nat, group, last, ...clubs] = row
  const [name, flag] = players.nats[nat] ?? ["", ""]
  return { first, last, goals, apps, nat: name, flag, group, clubs }
}

export type KimGuess = { player: number; name: string }

export type KimState = { guesses: KimGuess[]; done?: boolean }

export type KimResult = "correct" | "wrong" | "duplicate" | "over"

// "up": the answer's value is higher.
export type KimArrow = "up" | "down" | "equal"

export type KimMarks = {
  correct: boolean
  nat: boolean
  group: boolean
  clubs: ClubRef[]
  first: KimArrow
  last: KimArrow
  // Number of clubs.
  teams: KimArrow
  goals: KimArrow
  apps: KimArrow
}

export function kimInitialState(): KimState {
  return { guesses: [] }
}

export function kimPuzzleId(puzzle: KimPuzzle): string {
  return String(puzzle.player)
}

export function kimSolved(puzzle: KimPuzzle, state: KimState): boolean {
  return state.guesses.some((guess) => guess.player === puzzle.player)
}

export function kimFinished(puzzle: KimPuzzle, state: KimState): boolean {
  return kimSolved(puzzle, state) || state.guesses.length >= KIM_GUESSES || Boolean(state.done)
}

export function kimGiveUp(state: KimState): KimState {
  return { ...state, done: true }
}

export function kimGuess(puzzle: KimPuzzle, state: KimState, guess: KimGuess): { state: KimState; result: KimResult } {
  if (kimFinished(puzzle, state)) return { state, result: "over" }
  if (state.guesses.some((entry) => entry.player === guess.player)) return { state, result: "duplicate" }
  return { state: { guesses: [...state.guesses, guess] }, result: guess.player === puzzle.player ? "correct" : "wrong" }
}

function arrow(guess: number, answer: number): KimArrow {
  return answer > guess ? "up" : answer < guess ? "down" : "equal"
}

export function kimMarks(puzzle: KimPuzzle, player: number, row: KimRow): KimMarks {
  return {
    correct: player === puzzle.player,
    nat: row.nat === puzzle.nat,
    group: row.group === puzzle.group,
    clubs: puzzle.clubs.filter((club) => row.clubs.includes(club.id)),
    first: arrow(row.first, puzzle.first),
    last: arrow(row.last, puzzle.last),
    teams: arrow(row.clubs.length, puzzle.clubs.length),
    goals: arrow(row.goals, puzzle.goals),
    apps: arrow(row.apps, puzzle.apps),
  }
}

export function kimScore(puzzle: KimPuzzle, state: KimState): number {
  return kimSolved(puzzle, state) ? KIM_GUESSES + 1 - state.guesses.length : 0
}

const SQUARES: Record<KimArrow, string> = { up: "⬆️", down: "⬇️", equal: "🟩" }

// One row per guess: nationality, position, clubs, first season, last season, number of clubs, goals, apps.
export function kimShareText(marks: KimMarks[], number: number, url: string): string {
  const rows = marks.map((mark) =>
    mark.correct
      ? "🟩".repeat(8)
      : [
          mark.nat ? "🟩" : "⬜",
          mark.group ? "🟩" : "⬜",
          mark.clubs.length > 0 ? "🟨" : "⬜",
          SQUARES[mark.first],
          SQUARES[mark.last],
          SQUARES[mark.teams],
          SQUARES[mark.goals],
          SQUARES[mark.apps],
        ].join("")
  )
  const solved = marks.some((mark) => mark.correct)
  return [`Kim #${number}`, `${solved ? marks.length : "X"}/${KIM_GUESSES}`, ...rows, url].join("\n")
}

export function kimSeasonLabel(season: number, field: "first" | "last" = "first"): string {
  const label = `${season}/${String(season + 1).slice(-2)}`
  return field === "first" && season <= KIM_DATA_FROM ? `≤${label}` : label
}

// "Trabzonspor, Galatasaray · 2006–2021 · 412 maç · 187 gol"
export function kimLine(puzzle: KimPuzzle): string {
  const span = puzzle.first === puzzle.last
    ? kimSeasonLabel(puzzle.first)
    : puzzle.last === KIM_LAST_SEASON
      ? `${kimSeasonLabel(puzzle.first)}–${kimSeasonLabel(puzzle.last)}`
      : `${puzzle.first}–${puzzle.last + 1}`
  return [puzzle.clubs.map((club) => club.name).join(", "), span, `${puzzle.apps} maç`, `${puzzle.goals} gol`].join(" · ")
}
