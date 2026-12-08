import { describe, expect, it } from "vitest"
import { flagCode } from "@/lib/games/flags"
import type { HangisiPuzzle, HocaPuzzle, KariyerPuzzle } from "@/lib/games/types"
import { loadDataset } from "@/pipeline/games/dataset"
import { KESISIM_MIN_ANSWERS, type KesisimEntry, clubMembers, kesisimAnswers } from "@/pipeline/games/generate"
import { coachIndex, matchSeason, readCoaches, teamIndex } from "@/pipeline/games/hoca"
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

describe("hoca schedule", () => {
  const schedule = readSchedule<HocaPuzzle>("hoca")!
  const entries = Object.values(schedule.days)
  const coaches = new Set(coachIndex(data, readCoaches(), "2026-12-08").map(([id]) => id))
  const teams = new Set(teamIndex(data).map(([id]) => id))

  it("runs every day from 2026-12-08 to at least 2027-12-31", () => {
    expect(schedule.start).toBe("2026-12-08")
    continuous(schedule.days, schedule.start)
    expect(Object.keys(schedule.days).sort().at(-1)! >= "2027-12-31").toBe(true)
  })

  it("never repeats a match", () => {
    const matches = entries.map((entry) => entry.match)
    expect(new Set(matches).size).toBe(matches.length)
  })

  it("has eleven numbered, flagged players, known teams and a known coach", () => {
    for (const entry of entries) {
      const rows = entry.formation.split("-").map(Number)
      expect(rows.reduce((sum, count) => sum + count, 1)).toBe(11)
      expect(entry.players).toHaveLength(11)
      for (const player of entry.players) {
        expect(player.number).toBeGreaterThan(0)
        expect(flagCode(player.country)).not.toBe("")
      }
      expect(teams.has(entry.team.id) && teams.has(entry.opponent.id)).toBe(true)
      expect(entry.team.id).not.toBe(entry.opponent.id)
      expect(coaches.has(entry.coach.id)).toBe(true)
      expect(entry.season).toBe(matchSeason(entry.date))
      expect(entry.season).toBeGreaterThanOrEqual(2000)
    }
  })

  it("gives about half of the days to the big clubs", () => {
    const big = entries.filter((entry) => [141, 36, 114, 449].includes(entry.team.id)).length / entries.length
    expect(big).toBeGreaterThan(0.4)
    expect(big).toBeLessThan(0.6)
  })
})
