import { describe, expect, it } from "vitest"
import { formatScore } from "@/lib/games/meta"
import {
  siralaAnswer,
  siralaCanSubmit,
  siralaFinished,
  siralaInitialState,
  siralaLocked,
  siralaOrder,
  siralaScore,
  siralaShareText,
  siralaSolved,
  siralaSubmit,
  siralaSwap,
} from "@/lib/games/sirala"
import type { SiralaPuzzle } from "@/lib/games/types"
import { loadDataset } from "@/pipeline/games/dataset"
import { addDays, readSchedule } from "@/pipeline/games/schedule-file"
import {
  BIG_FOUR,
  clubsKey,
  playableTables,
  readTables,
  siralaFairness,
  siralaSense,
} from "@/pipeline/games/sirala"

// Alphabetical: A, B, C, D, E. Final order: B, D, A, E, C.
const puzzle: SiralaPuzzle = {
  season: 2010,
  clubs: [
    { id: 1, name: "A", pos: 3, pts: 50 },
    { id: 2, name: "B", pos: 1, pts: 70 },
    { id: 3, name: "C", pos: 15, pts: 30 },
    { id: 4, name: "D", pos: 2, pts: 60 },
    { id: 5, name: "E", pos: 9, pts: 40 },
  ],
}

describe("sirala", () => {
  it("starts alphabetical and swaps two clubs", () => {
    const state = siralaInitialState()
    expect(siralaOrder(puzzle, state)).toEqual([1, 2, 3, 4, 5])
    expect(siralaOrder(puzzle, siralaSwap(puzzle, state, 0, 1))).toEqual([2, 1, 3, 4, 5])
    expect(siralaAnswer(puzzle)).toEqual([2, 4, 1, 5, 3])
  })

  it("locks correct clubs after a try and needs a change before the next one", () => {
    let state = siralaSwap(puzzle, siralaInitialState(), 0, 1) // B A C D E: B right
    state = siralaSubmit(puzzle, state)
    expect(state.tries).toHaveLength(1)
    expect(siralaLocked(puzzle, state)).toEqual([true, false, false, false, false])
    expect(siralaSwap(puzzle, state, 0, 2)).toBe(state)
    expect(siralaCanSubmit(puzzle, state)).toBe(false)
    expect(siralaSubmit(puzzle, state)).toBe(state)

    state = siralaSwap(puzzle, state, 1, 3) // B D C A E
    state = siralaSubmit(puzzle, state)
    expect(siralaLocked(puzzle, state)).toEqual([true, true, false, false, false])
    state = siralaSwap(puzzle, state, 2, 3) // B D A C E
    state = siralaSwap(puzzle, state, 3, 4) // B D A E C
    state = siralaSubmit(puzzle, state)
    expect(siralaSolved(puzzle, state)).toBe(true)
    expect(siralaFinished(puzzle, state)).toBe(true)
    expect(siralaScore(puzzle, state)).toBe(2)
    expect(siralaSwap(puzzle, state, 2, 3)).toBe(state)
    expect(siralaShareText(puzzle, state, 7, "https://x/sirala")).toBe(
      ["Sırala #7", "3/4", "🟩⬜⬜⬜⬜", "🟩🟩⬜⬜⬜", "🟩🟩🟩🟩🟩", "https://x/sirala"].join("\n")
    )
    expect(formatScore("sirala", 2)).toBe("3/4")
  })

  it("scores 4 on the first try and 0 after four misses", () => {
    let solved = siralaInitialState()
    for (const [a, b] of [[0, 1], [1, 3], [2, 3], [3, 4]]) solved = siralaSwap(puzzle, solved, a, b)
    solved = siralaSubmit(puzzle, solved)
    expect(siralaScore(puzzle, solved)).toBe(4)

    // A B C D E and E B C D A have no club in place
    let state = siralaSubmit(puzzle, siralaInitialState())
    for (let index = 0; index < 4; index += 1) state = siralaSubmit(puzzle, siralaSwap(puzzle, state, 0, 4))
    expect(state.tries).toHaveLength(4)
    expect(siralaFinished(puzzle, state)).toBe(true)
    expect(siralaScore(puzzle, state)).toBe(0)
    expect(siralaShareText(puzzle, state, 1, "u").split("\n")[1]).toBe("X/4")
    expect(formatScore("sirala", 0)).toBe("X/4")
  })

  it("falls back to alphabetical for a broken stored order", () => {
    expect(siralaOrder(puzzle, { order: [1, 1, 2, 3, 4], tries: [] })).toEqual([1, 2, 3, 4, 5])
  })
})

describe("sirala schedule", () => {
  const data = loadDataset()
  const tables = readTables()
  const playable = playableTables(tables)
  const schedule = readSchedule<SiralaPuzzle>("sirala")!
  const days = Object.entries(schedule.days)
  const seasonsSince2000 = new Map<number, number>()
  for (const table of tables.filter((entry) => entry.season >= 2000 && entry.season <= 2025)) {
    for (const row of table.rows) seasonsSince2000.set(row.club, (seasonsSince2000.get(row.club) ?? 0) + 1)
  }
  const known = (id: number) => [...BIG_FOUR, 6890].includes(id) || (seasonsSince2000.get(id) ?? 0) >= 15

  it("uses completed seasons from 2000/01 to 2025/26 without 2011/12", () => {
    expect([...playable.keys()].sort((a, b) => a - b)).toEqual(
      Array.from({ length: 26 }, (_, index) => 2000 + index).filter((season) => season !== 2011)
    )
    for (const table of playable.values()) {
      expect(new Set(table.rows.map((row) => row.p)).size).toBe(1)
    }
  })

  it("runs every day from 2026-12-08 to at least 2027-12-31", () => {
    expect(schedule.start).toBe("2026-12-08")
    days.forEach(([dateKey], index) => expect(dateKey).toBe(addDays(schedule.start, index)))
    expect(days.at(-1)![0] >= "2027-12-31").toBe(true)
  })

  it("matches the final tables with five alphabetical clubs at least 3 points apart", () => {
    const fair = siralaFairness(data, tables)
    for (const [dateKey, entry] of days) expect([dateKey, fair(entry)]).toEqual([dateKey, []])
  })

  it("has known clubs, a big four club and both halves of the table", () => {
    const sense = siralaSense(tables)
    for (const [dateKey, entry] of days) {
      const size = playable.get(entry.season)!.rows.length
      const ids = entry.clubs.map((club) => club.id)
      expect(ids.filter(known).length, dateKey).toBeGreaterThanOrEqual(2)
      expect(ids.some((id) => BIG_FOUR.includes(id)), dateKey).toBe(true)
      expect(entry.clubs.some((club) => club.pos <= size / 2), dateKey).toBe(true)
      expect(entry.clubs.some((club) => club.pos > (size + 1) / 2), dateKey).toBe(true)
      expect([dateKey, sense(entry)]).toEqual([dateKey, []])
    }
  })

  it("never repeats a season within 20 days or the same five clubs", () => {
    const keys = days.map(([, entry]) => clubsKey(entry))
    expect(new Set(keys).size).toBe(keys.length)
    days.forEach(([dateKey, entry], index) => {
      for (const [otherKey, other] of days.slice(Math.max(0, index - 20), index)) {
        expect(other.season === entry.season, `${otherKey} ${dateKey}`).toBe(false)
      }
    })
  })

  it("puts a club on at most a third of its season's days, a big four club on at most half", () => {
    const bySeason = new Map<number, SiralaPuzzle[]>()
    for (const [, entry] of days) bySeason.set(entry.season, [...(bySeason.get(entry.season) ?? []), entry])
    for (const [season, entries] of bySeason) {
      const counts = new Map<number, number>()
      for (const entry of entries) for (const club of entry.clubs) counts.set(club.id, (counts.get(club.id) ?? 0) + 1)
      for (const [club, count] of counts) {
        expect(count, `${season} ${club}`).toBeLessThanOrEqual(entries.length / (BIG_FOUR.includes(club) ? 2 : 3))
      }
    }
  })

  it("shares at most three clubs with an earlier day of the same season", () => {
    days.forEach(([dateKey, entry], index) => {
      for (const [, other] of days.slice(0, index).filter(([, earlier]) => earlier.season === entry.season)) {
        const shared = entry.clubs.filter((club) => other.clubs.some((otherClub) => otherClub.id === club.id)).length
        expect(shared, dateKey).toBeLessThanOrEqual(3)
      }
    })
  })
})
