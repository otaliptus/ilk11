import type { HaftaMatch, HaftaPuzzle } from "@/lib/games/types"

export type HaftaPick = "1" | "X" | "2"

export const HAFTA_PICKS: HaftaPick[] = ["1", "X", "2"]

// One pick per match, null until picked.
export type HaftaState = { picks: Array<HaftaPick | null>; submitted: boolean }

const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"]

export function haftaInitialState(): HaftaState {
  return { picks: [], submitted: false }
}

export function haftaKey(puzzle: { season: number; round: number }): string {
  return `${puzzle.season}-${puzzle.round}`
}

export function haftaSeasonLabel(season: number): string {
  return `${season}/${String(season + 1).slice(-2)}`
}

// 12–14 Mart 2004, 28 Şubat – 2 Mart 2004, 30 Aralık 2001 – 2 Ocak 2002
export function haftaDates(puzzle: HaftaPuzzle): string {
  const dates = puzzle.matches.map((match) => match.date).sort()
  const [y1, m1, d1] = dates[0].split("-").map(Number)
  const [y2, m2, d2] = dates.at(-1)!.split("-").map(Number)
  if (y1 !== y2) return `${d1} ${MONTHS[m1 - 1]} ${y1} – ${d2} ${MONTHS[m2 - 1]} ${y2}`
  if (m1 !== m2) return `${d1} ${MONTHS[m1 - 1]} – ${d2} ${MONTHS[m2 - 1]} ${y2}`
  if (d1 !== d2) return `${d1}–${d2} ${MONTHS[m2 - 1]} ${y2}`
  return `${d2} ${MONTHS[m2 - 1]} ${y2}`
}

export function haftaResult(match: HaftaMatch): HaftaPick {
  return match.hg > match.ag ? "1" : match.hg === match.ag ? "X" : "2"
}

export function haftaPicks(puzzle: HaftaPuzzle, state: HaftaState): Array<HaftaPick | null> {
  return puzzle.matches.map((_, index) => {
    const pick = state.picks[index]
    return pick && HAFTA_PICKS.includes(pick) ? pick : null
  })
}

export function haftaFinished(puzzle: HaftaPuzzle, state: HaftaState): boolean {
  return state.submitted && haftaPicks(puzzle, state).every(Boolean)
}

export function haftaPick(puzzle: HaftaPuzzle, state: HaftaState, index: number, pick: HaftaPick): HaftaState {
  if (haftaFinished(puzzle, state) || !puzzle.matches[index] || !HAFTA_PICKS.includes(pick)) return state
  const picks = haftaPicks(puzzle, state)
  picks[index] = pick
  return { picks, submitted: false }
}

export function haftaCanSubmit(puzzle: HaftaPuzzle, state: HaftaState): boolean {
  return !haftaFinished(puzzle, state) && haftaPicks(puzzle, state).every(Boolean)
}

export function haftaSubmit(puzzle: HaftaPuzzle, state: HaftaState): HaftaState {
  if (!haftaCanSubmit(puzzle, state)) return state
  return { picks: haftaPicks(puzzle, state), submitted: true }
}

export function haftaMarks(puzzle: HaftaPuzzle, state: HaftaState): boolean[] {
  const picks = haftaPicks(puzzle, state)
  return puzzle.matches.map((match, index) => picks[index] === haftaResult(match))
}

export function haftaScore(puzzle: HaftaPuzzle, state: HaftaState): number {
  return haftaFinished(puzzle, state) ? haftaMarks(puzzle, state).filter(Boolean).length : 0
}

export function haftaShareText(puzzle: HaftaPuzzle, state: HaftaState, number: number, url: string): string {
  const marks = haftaMarks(puzzle, state)
    .map((correct) => (correct ? "🟩" : "🟥"))
    .join("")
  return [`Hafta #${number}`, `${haftaScore(puzzle, state)}/${puzzle.matches.length}`, marks, url].join("\n")
}
