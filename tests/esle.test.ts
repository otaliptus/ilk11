import { describe, expect, it } from "vitest"
import {
  esleAnswer,
  esleCanSubmit,
  esleFinished,
  esleInitialState,
  esleLocked,
  eslePair,
  eslePairs,
  esleScore,
  esleShareText,
  esleSolved,
  esleSubmit,
} from "@/lib/games/esle"
import { formatScore } from "@/lib/games/meta"
import type { EslePuzzle } from "@/lib/games/types"
import { clubName, loadDataset } from "@/pipeline/games/dataset"
import {
  ESLE_BIG,
  ESLE_LEAD,
  ESLE_MAX_BIG,
  ESLE_MIN_CROSSED,
  ESLE_REPEAT_DAYS,
  ESLE_TOGETHER_DAYS,
  esleCheck,
  esleContext,
  esleCrossed,
  eslePairKeys,
  esleSetKey,
} from "@/pipeline/games/esle"
import { addDays, dayNumber, readSchedule } from "@/pipeline/games/schedule-file"

// Player i's top club is club (i + 1) % 5.
const puzzle: EslePuzzle = {
  clubs: [1, 2, 3, 4, 5].map((id) => ({ id, name: `K${id}` })),
  players: [0, 1, 2, 3, 4].map((index) => ({
    id: 10 + index,
    name: `P${index}`,
    apps: [0, 1, 2, 3, 4].map((column) => (column === (index + 1) % 5 ? 100 : column === index ? 50 : 0)),
  })),
}

function pairAll(state = esleInitialState(), clubs: number[]) {
  return clubs.reduce((next, club, index) => eslePair(puzzle, next, index, club), state)
}

describe("esle", () => {
  it("answers each player's top club", () => {
    expect(esleAnswer(puzzle)).toEqual([2, 3, 4, 5, 1])
  })

  it("pairs a player with a club, moving the club off any other player", () => {
    let state = eslePair(puzzle, esleInitialState(), 0, 3)
    expect(eslePairs(puzzle, state)).toEqual([3, null, null, null, null])
    state = eslePair(puzzle, state, 1, 3)
    expect(eslePairs(puzzle, state)).toEqual([null, 3, null, null, null])
    state = eslePair(puzzle, state, 1, 4)
    expect(eslePairs(puzzle, state)).toEqual([null, 4, null, null, null])
    expect(eslePair(puzzle, state, 0, 99)).toBe(state)
    expect(eslePair(puzzle, state, 7, 1)).toBe(state)
  })

  it("needs all five paired and a change before each try, and locks right pairs", () => {
    let state = eslePair(puzzle, esleInitialState(), 0, 2)
    expect(esleCanSubmit(puzzle, state)).toBe(false)
    expect(esleSubmit(puzzle, state)).toBe(state)

    state = esleSubmit(puzzle, pairAll(state, [2, 1, 3, 4, 5])) // P0 right
    expect(esleLocked(puzzle, state)).toEqual([true, false, false, false, false])
    expect(esleCanSubmit(puzzle, state)).toBe(false)
    expect(eslePair(puzzle, state, 0, 1)).toBe(state)
    expect(eslePair(puzzle, state, 1, 2)).toBe(state)

    state = esleSubmit(puzzle, pairAll(state, [2, 3, 1, 4, 5])) // P0, P1 right
    expect(esleLocked(puzzle, state)).toEqual([true, true, false, false, false])
    state = esleSubmit(puzzle, pairAll(state, [2, 3, 4, 5, 1]))
    expect(esleSolved(puzzle, state)).toBe(true)
    expect(esleFinished(puzzle, state)).toBe(true)
    expect(esleScore(puzzle, state)).toBe(1)
    expect(eslePair(puzzle, state, 2, 1)).toBe(state)
    expect(esleShareText(puzzle, state, 7, "https://x/esle")).toBe(
      ["Eşle #7", "3/3", "🟩⬜⬜⬜⬜", "🟩🟩⬜⬜⬜", "🟩🟩🟩🟩🟩", "https://x/esle"].join("\n")
    )
    expect(formatScore("esle", 1)).toBe("3/3")
  })

  it("scores 3 on the first try and 0 after three misses", () => {
    expect(esleScore(puzzle, esleSubmit(puzzle, pairAll(undefined, [2, 3, 4, 5, 1])))).toBe(3)
    let state = esleInitialState()
    for (const clubs of [[1, 2, 3, 4, 5], [5, 1, 2, 3, 4], [1, 2, 3, 4, 5]]) state = esleSubmit(puzzle, pairAll(state, clubs))
    expect(state.tries).toHaveLength(3)
    expect(esleFinished(puzzle, state)).toBe(true)
    expect(esleScore(puzzle, state)).toBe(0)
    expect(esleShareText(puzzle, state, 1, "u").split("\n")[1]).toBe("X/3")
    expect(formatScore("esle", 0)).toBe("X/3")
  })

  it("drops broken stored pairs", () => {
    expect(eslePairs(puzzle, { pairs: [1, 1, 9, null], tries: [] })).toEqual([1, null, null, null, null])
  })
})

describe("esle schedule", () => {
  const data = loadDataset()
  const everyone = loadDataset(0)
  const context = esleContext(data, everyone)
  const schedule = readSchedule<EslePuzzle>("esle")!
  const days = Object.entries(schedule.days).sort(([a], [b]) => a.localeCompare(b))
  const done = (player: number) => data.byPlayer.get(player)!.filter((stint) => stint.season <= 2025)
  const appsAt = (player: number) => {
    const apps = new Map<number, number>()
    for (const stint of done(player)) apps.set(stint.club, (apps.get(stint.club) ?? 0) + stint.apps)
    return apps
  }

  it("runs every day from 2026-12-08 to at least 2027-12-31", () => {
    expect(schedule.start).toBe("2026-12-08")
    days.forEach(([key], index) => expect(key).toBe(addDays(schedule.start, index)))
    expect(days.at(-1)![0] >= "2027-12-31").toBe(true)
  })

  it("passes the build check", () => {
    for (const [dateKey, entry] of days) expect(esleCheck(context, entry), dateKey).toEqual([])
  })

  it("uses known players from 2000/01 on with one clear top club among the shown", () => {
    for (const [dateKey, entry] of days) {
      for (const player of entry.players) {
        expect(everyone.byPlayer.get(player.id)!.some((stint) => stint.season < 2000 && stint.apps > 0), dateKey).toBe(false)
        const apps = appsAt(player.id)
        const [[top, most], second] = [...apps].sort((a, b) => b[1] - a[1])
        const total = done(player.id).reduce((sum, stint) => sum + stint.apps, 0)
        const goals = done(player.id).reduce((sum, stint) => sum + stint.goals, 0)
        const big = Math.max(...ESLE_BIG.map((club) => apps.get(club) ?? 0))
        const label = `${dateKey} ${player.name}`
        expect(total >= 150 || (most >= 100 && ESLE_BIG.includes(top)), label).toBe(true)
        expect(most, label).toBeGreaterThanOrEqual(80)
        expect(ESLE_BIG.includes(top) || most >= 120 || goals >= 40 || big >= 60, label).toBe(true)
        expect(most - (second?.[1] ?? 0), `${dateKey} ${player.name}`).toBeGreaterThanOrEqual(ESLE_LEAD)
        expect(entry.clubs.map((club) => club.id)).toContain(top)
      }
    }
  })

  it("shows today's club names in alphabetical order, at most 3 big clubs, 3+ crossed players", () => {
    for (const [dateKey, entry] of days) {
      const names = entry.clubs.map((club) => club.name)
      expect(names, dateKey).toEqual([...names].sort((a, b) => a.localeCompare(b, "tr")))
      for (const club of entry.clubs) expect(club.name).toBe(clubName(data, club.id))
      expect(entry.clubs.filter((club) => ESLE_BIG.includes(club.id)).length, dateKey).toBeLessThanOrEqual(ESLE_MAX_BIG)
      expect(esleCrossed(entry), dateKey).toBeGreaterThanOrEqual(ESLE_MIN_CROSSED)
    }
  })

  it("does not line players up with their clubs", () => {
    const aligned = days.filter(([, entry]) => esleAnswer(entry).every((club, index) => entry.clubs[index].id === club))
    expect(aligned.length).toBeLessThan(5)
  })

  it(`never shows a player twice within ${ESLE_REPEAT_DAYS} days, two together within ${ESLE_TOGETHER_DAYS} or the same five twice`, () => {
    const last = new Map<number, string>()
    const together = new Map<string, string>()
    const sets = new Set<string>()
    for (const [dateKey, entry] of days) {
      for (const player of entry.players) {
        const before = last.get(player.id)
        if (before) expect(dayNumber(before, dateKey) - 1, `${dateKey} ${player.name}`).toBeGreaterThanOrEqual(ESLE_REPEAT_DAYS)
        last.set(player.id, dateKey)
      }
      for (const pair of eslePairKeys(entry)) {
        const before = together.get(pair)
        if (before) expect(dayNumber(before, dateKey) - 1, `${dateKey} ${pair}`).toBeGreaterThan(ESLE_TOGETHER_DAYS)
        together.set(pair, dateKey)
      }
      expect(sets.has(esleSetKey(entry)), dateKey).toBe(false)
      sets.add(esleSetKey(entry))
    }
  })
})
