import { NEW_GAMES } from "@/lib/games/meta"
import type { HocaPuzzle } from "@/lib/games/types"
import { TEAM_CONFIGS, type TeamConfig } from "@/lib/teams"

export const HOCA_GUESSES = 6

// Opened one per wrong guess, in this order.
export const HOCA_CLUES = ["Forma numaraları", "Sezon", "Bölge", "Teknik direktör", "Rakip"] as const

// Geographic region of every club that can be a Kadro team, by Transfermarkt club id.
export const HOCA_REGIONS: Record<number, string> = {
  141: "Marmara", 36: "Marmara", 114: "Marmara", 6890: "Marmara", 10484: "Marmara", 924: "Marmara",
  6646: "Marmara", 7160: "Marmara", 24245: "Marmara", 3209: "Marmara", 20: "Marmara", 120: "Marmara",
  2463: "Marmara", 20698: "Marmara",
  1467: "Ege", 2375: "Ege", 833: "Ege", 1267: "Ege", 19771: "Ege", 2750: "Ege", 44006: "Ege",
  589: "Akdeniz", 11282: "Akdeniz", 3840: "Akdeniz", 6: "Akdeniz", 3216: "Akdeniz", 7775: "Akdeniz",
  820: "İç Anadolu", 868: "İç Anadolu", 2944: "İç Anadolu", 10483: "İç Anadolu", 3205: "İç Anadolu",
  6894: "İç Anadolu", 2381: "İç Anadolu", 2293: "İç Anadolu", 825: "İç Anadolu", 740: "İç Anadolu",
  449: "Karadeniz", 126: "Karadeniz", 152: "Karadeniz", 11688: "Karadeniz", 2323: "Karadeniz",
  1511: "Karadeniz", 1506: "Karadeniz", 37951: "Karadeniz",
  1264: "Doğu Anadolu", 19789: "Doğu Anadolu", 2292: "Doğu Anadolu", 39722: "Doğu Anadolu",
  524: "Güneydoğu Anadolu", 2832: "Güneydoğu Anadolu", 845: "Güneydoğu Anadolu", 1291: "Güneydoğu Anadolu",
  12382: "Güneydoğu Anadolu",
}

export type HocaGuess = { id: number; name: string }

export type HocaState = { guesses: HocaGuess[]; done?: boolean }

export type HocaResult = "correct" | "wrong" | "duplicate" | "over"

export function hocaInitialState(): HocaState {
  return { guesses: [] }
}

export function hocaPuzzleId(puzzle: HocaPuzzle): string {
  return `${puzzle.match}-${puzzle.team.id}`
}

export function hocaSeasonLabel(season: number): string {
  return `${season}/${String(season + 1).slice(-2)}`
}

export function hocaSolved(puzzle: HocaPuzzle, state: HocaState): boolean {
  return state.guesses.some((guess) => guess.id === puzzle.team.id)
}

export function hocaFinished(puzzle: HocaPuzzle, state: HocaState): boolean {
  return hocaSolved(puzzle, state) || state.guesses.length >= HOCA_GUESSES || Boolean(state.done)
}

export function hocaGiveUp(state: HocaState): HocaState {
  return { ...state, done: true }
}

// How many clues are open; all of them once the game is over.
export function hocaClues(puzzle: HocaPuzzle, state: HocaState): number {
  return hocaFinished(puzzle, state) ? HOCA_CLUES.length : Math.min(state.guesses.length, HOCA_CLUES.length)
}

export function hocaGuess(puzzle: HocaPuzzle, state: HocaState, guess: HocaGuess): { state: HocaState; result: HocaResult } {
  if (hocaFinished(puzzle, state)) return { state, result: "over" }
  if (state.guesses.some((entry) => entry.id === guess.id)) return { state, result: "duplicate" }
  const next = { guesses: [...state.guesses, guess] }
  return { state: next, result: guess.id === puzzle.team.id ? "correct" : "wrong" }
}

export function hocaScore(puzzle: HocaPuzzle, state: HocaState): number {
  return hocaSolved(puzzle, state) ? HOCA_GUESSES + 1 - state.guesses.length : 0
}

export function hocaShareText(puzzle: HocaPuzzle, state: HocaState, number: number, url: string): string {
  const used = hocaSolved(puzzle, state) ? state.guesses.length : "X"
  const squares = state.guesses.map((guess) => (guess.id === puzzle.team.id ? "🟩" : "🟥")).join("")
  return [`${NEW_GAMES.hoca.title} #${number}`, `${used}/${HOCA_GUESSES}`, squares, url].join("\n")
}

export const HOCA_GREY_KIT: TeamConfig = { primary: "#64748B", secondary: "#475569", pattern: "solid" }

// Shirt colours by Transfermarkt club id.
export const HOCA_KITS: Record<number, TeamConfig> = {
  141: TEAM_CONFIGS["Galatasaray"],
  36: TEAM_CONFIGS["Fenerbahce"],
  114: TEAM_CONFIGS["Besiktas"],
  449: TEAM_CONFIGS["Trabzonspor"],
  2381: TEAM_CONFIGS["Sivasspor"],
  589: TEAM_CONFIGS["Antalyaspor"],
  924: TEAM_CONFIGS["Istanbulspor"],
  10484: TEAM_CONFIGS["Kasimpasa"],
  7775: TEAM_CONFIGS["Hatayspor"],
  3205: TEAM_CONFIGS["Kayserispor"],
  2832: TEAM_CONFIGS["Gaziantep FK"],
  2293: TEAM_CONFIGS["Konyaspor"],
  11282: TEAM_CONFIGS["Alanyaspor"],
  126: TEAM_CONFIGS["Rizespor"],
  6890: TEAM_CONFIGS["Basaksehir"],
  11688: TEAM_CONFIGS["Giresunspor"],
  2375: TEAM_CONFIGS["Altay"],
  6646: TEAM_CONFIGS["Fatih Karagumruk"],
  868: TEAM_CONFIGS["Ankaragucu"],
  3209: TEAM_CONFIGS["Pendikspor"],
  3840: TEAM_CONFIGS["Adana Demirspor"],
  1467: TEAM_CONFIGS["Goztepe"],
  152: TEAM_CONFIGS["Samsunspor"],
  24245: TEAM_CONFIGS["Umraniyespor"],
  19789: TEAM_CONFIGS["Yeni Malatyaspor"],
  6: { primary: "#F47B20", secondary: "#FFFFFF", pattern: "solid" },
  20: { primary: "#00843D", secondary: "#FFFFFF", pattern: "striped" },
  120: { primary: "#00843D", secondary: "#000000", pattern: "striped" },
  524: { primary: "#D6001C", secondary: "#000000", pattern: "striped" },
  820: { primary: "#E30613", secondary: "#000000", pattern: "half" },
  825: { primary: "#E30613", secondary: "#000000", pattern: "striped" },
  833: { primary: "#00843D", secondary: "#000000", pattern: "striped" },
  845: { primary: "#E30613", secondary: "#00843D", pattern: "striped" },
  1267: { primary: "#000000", secondary: "#FFFFFF", pattern: "striped" },
  1506: { primary: "#E30613", secondary: "#003DA5", pattern: "striped" },
  1766: { primary: "#0057B8", secondary: "#FFFFFF", pattern: "solid" },
  2292: { primary: "#7A1F2B", secondary: "#FFFFFF", pattern: "solid" },
  2463: { primary: "#00843D", secondary: "#000000", pattern: "striped" },
  2750: { primary: "#FFD200", secondary: "#002A5C", pattern: "solid" },
  2944: { primary: "#1B2A5C", secondary: "#FFFFFF", pattern: "solid" },
  3216: { primary: "#E30613", secondary: "#002A5C", pattern: "striped" },
  7160: { primary: "#5B2C83", secondary: "#FFD200", pattern: "solid" },
  19771: { primary: "#00843D", secondary: "#000000", pattern: "striped" },
  39722: { primary: "#0057B8", secondary: "#FFFFFF", pattern: "solid" },
  44006: { primary: "#00843D", secondary: "#FFFFFF", pattern: "solid" },
}
