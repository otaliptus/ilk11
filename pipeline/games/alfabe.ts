import { ALFABE_LETTERS, nameLetters, surnameLetter } from "@/lib/games/alfabe"
import { seededRandom } from "@/lib/games/rng"
import type { AlfabeLetter, AlfabePuzzle } from "@/lib/games/types"
import { type Dataset, clubName } from "./dataset"
import { addDays, dayNumber } from "./schedule-file"

// Galatasaray, Fenerbahçe, Beşiktaş and Trabzonspor: every other day.
export const ALFABE_TOP_CLUBS = [141, 36, 114, 449]
// The top clubs and Başakşehir, plus clubs with ALFABE_MIN_SEASONS seasons.
export const ALFABE_BIG_CLUBS = [...ALFABE_TOP_CLUBS, 6890]
export const ALFABE_MIN_SEASONS = 12
// Well known: apps or goals for the club. Counted over completed seasons, so they do not move with data refreshes.
export const ALFABE_KNOWN = { apps: 30, goals: 10 }
export const ALFABE_KNOWN_UNTIL = 2025
export const ALFABE_MIN_KNOWN = 3
export const ALFABE_EXAMPLES = 3
// Hard letters have at most ALFABE_HARD_KNOWN well-known answers. 2 or 3 a day, more only when the club needs them.
export const ALFABE_HARD_KNOWN = 4
export const ALFABE_HARD = { min: 2, max: 4 }
export const ALFABE_CLUB_GAP_DAYS = 7
const TRIES = 200

export type AlfabeTable = {
  club: number
  // Letter -> every player with an app for the club, by id.
  ids: Map<string, number[]>
  // Letter -> well-known players, most apps first.
  known: Map<string, number[]>
  // Letters with ALFABE_MIN_KNOWN well-known answers, and the hard ones among them.
  letters: string[]
  hard: Set<string>
}

export type AlfabeContext = { data: Dataset; tables: AlfabeTable[] }

export function alfabeClubs(data: Dataset): number[] {
  const seasons = new Map<number, Set<number>>()
  for (const stint of data.stints) {
    if (stint.season > ALFABE_KNOWN_UNTIL) continue
    seasons.set(stint.club, (seasons.get(stint.club) ?? new Set()).add(stint.season))
  }
  const long = [...seasons].filter(([, set]) => set.size >= ALFABE_MIN_SEASONS).map(([club]) => club)
  return [...new Set([...ALFABE_BIG_CLUBS, ...long])]
}

// everyone: the dataset with all seasons; players from data are accepted for the club at any time.
export function alfabeTable(data: Dataset, club: number, everyone: Dataset = data): AlfabeTable {
  const all = new Set<number>()
  for (const stint of everyone.stints) {
    if (stint.club === club && stint.apps >= 1 && data.byPlayer.has(stint.player)) all.add(stint.player)
  }
  const done = new Map<number, { apps: number; goals: number }>()
  for (const stint of data.stints) {
    if (stint.club !== club || stint.apps < 1 || stint.season > ALFABE_KNOWN_UNTIL) continue
    const total = done.get(stint.player) ?? { apps: 0, goals: 0 }
    done.set(stint.player, { apps: total.apps + stint.apps, goals: total.goals + stint.goals })
  }
  const letterOf = (id: number) => surnameLetter(data.players.get(id)?.name ?? "")
  // Accepted answers match on first name or surname; letters and examples go by surname.
  const ids = new Map<string, number[]>()
  for (const id of [...all].sort((a, b) => a - b)) {
    for (const letter of nameLetters(data.players.get(id)?.name ?? "")) ids.set(letter, [...(ids.get(letter) ?? []), id])
  }
  const known = new Map<string, number[]>()
  const ranked = [...done]
    .filter(([, total]) => total.apps >= ALFABE_KNOWN.apps || total.goals >= ALFABE_KNOWN.goals)
    .sort(([a, x], [b, y]) => y.apps - x.apps || y.goals - x.goals || a - b)
  for (const [id] of ranked) {
    const letter = letterOf(id)
    if (letter) known.set(letter, [...(known.get(letter) ?? []), id])
  }
  const letters = [...known].filter(([, list]) => list.length >= ALFABE_MIN_KNOWN).map(([letter]) => letter).sort()
  const hard = new Set(letters.filter((letter) => known.get(letter)!.length <= ALFABE_HARD_KNOWN))
  return { club, ids, known, letters, hard }
}

export function alfabeContext(data: Dataset, everyone: Dataset = data): AlfabeContext {
  return { data, tables: alfabeClubs(data).map((club) => alfabeTable(data, club, everyone)) }
}

export function alfabePuzzle(context: AlfabeContext, table: AlfabeTable, letters: string[]): AlfabePuzzle {
  const name = (id: number) => context.data.players.get(id)?.name ?? String(id)
  return {
    club: { id: table.club, name: clubName(context.data, table.club) },
    letters: [...letters].sort().map(
      (letter): AlfabeLetter => ({
        letter,
        ids: table.ids.get(letter) ?? [],
        examples: (table.known.get(letter) ?? []).slice(0, ALFABE_EXAMPLES).map((id) => ({ id, name: name(id) })),
      })
    ),
  }
}

// Hard letters a set needs: 2 or 3 by choice, more when there are too few easy ones. null when it cannot be done.
function hardRange(table: AlfabeTable): [number, number] | null {
  const easy = table.letters.length - table.hard.size
  const min = Math.max(ALFABE_HARD.min, ALFABE_LETTERS - easy)
  const max = Math.min(ALFABE_HARD.max, table.hard.size)
  return min <= max ? [min, max] : null
}

export function alfabeProblems(table: AlfabeTable, letters: string[]): string[] {
  const problems: string[] = []
  if (letters.length !== ALFABE_LETTERS || new Set(letters).size !== letters.length) problems.push("needs 10 distinct letters")
  if (letters.join("") !== [...letters].sort().join("")) problems.push("letters are not in A–Z order")
  for (const letter of letters) {
    if (!table.letters.includes(letter)) problems.push(`${letter} has ${table.known.get(letter)?.length ?? 0} well-known answers`)
  }
  const hard = letters.filter((letter) => table.hard.has(letter)).length
  if (hard < ALFABE_HARD.min || hard > ALFABE_HARD.max) problems.push(`${hard} hard letters`)
  return problems
}

// A letter set the club has not had, with the letters it had least often first. null when none is left.
function pickLetters(table: AlfabeTable, past: string[][], random: () => number): string[] | null {
  const range = hardRange(table)
  if (!range) return null
  const uses = new Map<string, number>()
  for (const letters of past) for (const letter of letters) uses.set(letter, (uses.get(letter) ?? 0) + 1)
  const last = new Set(past.at(-1) ?? [])
  const seen = new Set(past.map((letters) => letters.join("")))
  for (let attempt = 0; attempt < TRIES; attempt += 1) {
    const noise = 1 + attempt / 10
    const rank = (letters: string[]) =>
      letters
        .map((letter) => ({ letter, score: (uses.get(letter) ?? 0) + (last.has(letter) ? 1 : 0) + noise * random() }))
        .sort((a, b) => a.score - b.score)
        .map((entry) => entry.letter)
    const [min, max] = range
    const wanted = Math.min(max, Math.max(min, ALFABE_HARD.min + Math.floor(random() * 2)))
    const hard = rank(table.letters.filter((letter) => table.hard.has(letter))).slice(0, wanted)
    const easy = rank(table.letters.filter((letter) => !table.hard.has(letter))).slice(0, ALFABE_LETTERS - wanted)
    const letters = [...hard, ...easy].sort()
    if (!seen.has(letters.join(""))) return letters
  }
  return null
}

// Odd days go to a top club, even days to the others. In each group the club on the fewest days goes first, if it
// has not been on in the last ALFABE_CLUB_GAP_DAYS days and still has a new letter set.
export function generateAlfabe(
  context: AlfabeContext,
  dateKey: string,
  start: string,
  previous: Record<string, AlfabePuzzle>
): AlfabePuzzle {
  const random = seededRandom(`alfabe:${dateKey}`)
  const earlier = Object.entries(previous)
    .filter(([key]) => key < dateKey)
    .sort(([a], [b]) => a.localeCompare(b))
  const recent = new Set(
    earlier.filter(([key]) => key >= addDays(dateKey, -ALFABE_CLUB_GAP_DAYS)).map(([, puzzle]) => puzzle.club.id)
  )
  const top = dayNumber(start, dateKey) % 2 === 1
  const options = context.tables
    .filter((table) => !recent.has(table.club))
    .map((table) => ({
      table,
      group: ALFABE_TOP_CLUBS.includes(table.club) === top ? 0 : 1,
      past: earlier
        .filter(([, puzzle]) => puzzle.club.id === table.club)
        .map(([, puzzle]) => puzzle.letters.map((entry) => entry.letter)),
      order: random(),
    }))
    .sort((a, b) => a.group - b.group || a.past.length - b.past.length || a.order - b.order)
  for (const { table, past } of options) {
    const letters = pickLetters(table, past, random)
    if (letters) return alfabePuzzle(context, table, letters)
  }
  throw new Error(`alfabe: no puzzle for ${dateKey}`)
}

// Rules the published puzzle must keep, checked against the data. Ids may grow with new data, never shrink.
export function alfabeCheck(context: AlfabeContext, puzzle: AlfabePuzzle): string[] {
  const table = context.tables.find((entry) => entry.club === puzzle.club.id)
  if (!table) return [`club ${puzzle.club.id} is not in the pool`]
  const letters = puzzle.letters.map((entry) => entry.letter)
  const problems = alfabeProblems(table, letters)
  const fresh = alfabePuzzle(context, table, letters)
  if (puzzle.club.name !== fresh.club.name) problems.push(`club name ${puzzle.club.name} is not ${fresh.club.name}`)
  puzzle.letters.forEach((entry, index) => {
    const valid = new Set(fresh.letters[index].ids)
    const stale = entry.ids.filter((id) => !valid.has(id))
    if (stale.length > 0) problems.push(`${entry.letter}: ${stale.join(", ")} not valid`)
    if (JSON.stringify(entry.examples) !== JSON.stringify(fresh.letters[index].examples)) {
      problems.push(`${entry.letter}: examples do not match the data`)
    }
  })
  return problems
}

// The published puzzle: the frozen one with players who have played for the club since it was made.
export function alfabeFresh(context: AlfabeContext, puzzle: AlfabePuzzle): AlfabePuzzle {
  const table = context.tables.find((entry) => entry.club === puzzle.club.id)
  if (!table) return puzzle
  return {
    ...puzzle,
    letters: puzzle.letters.map((entry) => ({
      ...entry,
      ids: [...new Set([...entry.ids, ...(table.ids.get(entry.letter) ?? [])])].sort((a, b) => a - b),
    })),
  }
}
