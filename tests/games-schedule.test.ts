import { describe, expect, it } from "vitest"
import type { HangisiPuzzle, KariyerPuzzle } from "@/lib/games/types"
import { loadDataset } from "@/pipeline/games/dataset"
import { KESISIM_MIN_ANSWERS, type KesisimEntry, clubMembers, kesisimAnswers } from "@/pipeline/games/generate"
import { addDays, readSchedule } from "@/pipeline/games/schedule-file"

const data = loadDataset()

function continuous(days: Record<string, unknown>, start: string) {
  const keys = Object.keys(days).sort()
  expect(keys[0]).toBe(start)
  keys.forEach((key, index) => expect(key).toBe(addDays(start, index)))
}

describe("kesisim schedule", () => {
  const schedule = readSchedule<KesisimEntry>("kesisim")!
  const members = clubMembers(data)

  it("is continuous with six distinct clubs and enough answers per cell", () => {
    continuous(schedule.days, schedule.start)
    for (const entry of Object.values(schedule.days)) {
      expect(new Set([...entry.rows, ...entry.cols]).size).toBe(6)
      for (const cell of kesisimAnswers(members, entry)) expect(cell.length).toBeGreaterThanOrEqual(KESISIM_MIN_ANSWERS)
    }
  })
})

describe("kariyer schedule", () => {
  const schedule = readSchedule<KariyerPuzzle>("kariyer")!

  it("is continuous with known, unique players", () => {
    continuous(schedule.days, schedule.start)
    const players = Object.values(schedule.days).map((entry) => entry.player)
    expect(new Set(players).size).toBe(players.length)
    for (const entry of Object.values(schedule.days)) {
      expect(data.players.has(entry.player)).toBe(true)
      expect(entry.rows.length).toBeGreaterThanOrEqual(2)
      expect(entry.name.length).toBeGreaterThan(0)
    }
  })
})

describe("hangisi schedule", () => {
  const schedule = readSchedule<HangisiPuzzle>("hangisi")!

  it("is continuous with ten untied rounds and no repeated player in a day", () => {
    continuous(schedule.days, schedule.start)
    for (const entry of Object.values(schedule.days)) {
      expect(entry.rounds).toHaveLength(10)
      const ids = entry.rounds.flatMap((round) => [round.a.player, round.b.player])
      expect(new Set(ids).size).toBe(ids.length)
      for (const round of entry.rounds) expect(round.a.value).not.toBe(round.b.value)
    }
  })
})
