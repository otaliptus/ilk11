import { describe, expect, it } from "vitest"
import {
  type HaftaState,
  haftaCanSubmit,
  haftaDates,
  haftaFinished,
  haftaInitialState,
  haftaKey,
  haftaMarks,
  haftaPick,
  haftaPicks,
  haftaResult,
  haftaScore,
  haftaShareText,
  haftaSubmit,
} from "@/lib/games/hafta"
import { formatScore } from "@/lib/games/meta"
import type { HaftaPuzzle } from "@/lib/games/types"
import {
  HAFTA_FALLBACK_GAPS,
  HAFTA_LATE_ROUNDS,
  HAFTA_MAX_SPAN_DAYS,
  HAFTA_REUSE_DAYS,
  HAFTA_SEASON_GAP_DAYS,
  type Fixture,
  haftaBig,
  haftaCheck,
  haftaContext,
  haftaTable,
  planHafta,
  readClubNames,
  readFixtures,
} from "@/pipeline/games/hafta"
import { addDays, dayNumber, readSchedule } from "@/pipeline/games/schedule-file"

const team = (id: number, pos: number) => ({ id, name: `K${id}`, pos })

// Results: 1, X, 2.
const puzzle: HaftaPuzzle = {
  season: 2010,
  round: 12,
  matches: [
    { date: "2010-11-27", home: team(1, 1), away: team(2, 5), hg: 2, ag: 0 },
    { date: "2010-11-28", home: team(3, 2), away: team(4, 9), hg: 1, ag: 1 },
    { date: "2010-11-29", home: team(5, 7), away: team(6, 3), hg: 0, ag: 3 },
  ],
}

describe("hafta", () => {
  it("reads 1, X and 2 from the score", () => {
    expect(puzzle.matches.map(haftaResult)).toEqual(["1", "X", "2"])
  })

  it("changes picks until submitted, and submits only when every match is picked", () => {
    let state = haftaPick(puzzle, haftaInitialState(), 0, "X")
    state = haftaPick(puzzle, state, 0, "1")
    state = haftaPick(puzzle, state, 1, "2")
    expect(haftaPicks(puzzle, state)).toEqual(["1", "2", null])
    expect(haftaCanSubmit(puzzle, state)).toBe(false)
    expect(haftaSubmit(puzzle, state)).toBe(state)
    expect(haftaPick(puzzle, state, 5, "1")).toBe(state)

    state = haftaSubmit(puzzle, haftaPick(puzzle, state, 2, "2"))
    expect(haftaFinished(puzzle, state)).toBe(true)
    expect(haftaPick(puzzle, state, 1, "X")).toBe(state)
    expect(haftaSubmit(puzzle, state)).toBe(state)
    expect(haftaMarks(puzzle, state)).toEqual([true, false, true])
    expect(haftaScore(puzzle, state)).toBe(2)
    expect(haftaShareText(puzzle, state, 7, "https://x/hafta")).toBe(["Hafta #7", "2/3", "🟩🟥🟩", "https://x/hafta"].join("\n"))
    expect(formatScore("hafta", 2)).toBe("2 doğru")
  })

  it("scores 0 before submitting and drops broken stored picks", () => {
    const state = { picks: ["1", "Q", null], submitted: true } as unknown as HaftaState
    expect(haftaPicks(puzzle, state)).toEqual(["1", null, null])
    expect(haftaFinished(puzzle, state)).toBe(false)
    expect(haftaScore(puzzle, state)).toBe(0)
  })

  it("writes the date range in Turkish", () => {
    const on = (...dates: string[]) => ({ ...puzzle, matches: dates.map((date) => ({ ...puzzle.matches[0], date })) })
    expect(haftaDates(puzzle)).toBe("27–29 Kasım 2010")
    expect(haftaDates(on("2004-02-28", "2004-03-01"))).toBe("28 Şubat – 1 Mart 2004")
    expect(haftaDates(on("2001-12-30", "2002-01-02"))).toBe("30 Aralık 2001 – 2 Ocak 2002")
    expect(haftaDates(on("2021-05-08"))).toBe("8 Mayıs 2021")
  })

  it("ranks by points, goal difference, goals scored, and equal records share a position", () => {
    const game = (home: number, away: number, hg: number, ag: number): Fixture => ({
      season: 2010,
      round: 1,
      date: "2010-08-01",
      home,
      away,
      hg,
      ag,
      match: 0,
    })
    const table = haftaTable([1, 2, 3, 4, 5, 6], [game(1, 2, 3, 0), game(3, 4, 2, 0), game(5, 6, 1, 1)])
    expect(table.map((row) => [row.club, row.pts, row.pos])).toEqual([
      [1, 3, 1],
      [3, 3, 2],
      [5, 1, 3],
      [6, 1, 3],
      [4, 0, 5],
      [2, 0, 6],
    ])
  })
})

describe("hafta rounds", () => {
  const context = haftaContext()
  const round = (season: number, number: number) => context.rounds.find((entry) => entry.season === season && entry.round === number)!
  const position = (season: number, number: number, club: number) => round(season, number).table.find((row) => row.club === club)!.pos

  it("has the 2010/11 title race going into the last round", () => {
    expect(position(2010, 34, 36)).toBe(1)
    expect(position(2010, 34, 449)).toBe(2)
    expect(round(2010, 34).title).toBe(true)
  })

  it("leaves out 2022/23 rounds with forfeits after the earthquake", () => {
    expect(context.candidates.some((entry) => entry.season === 2022 && entry.round >= 24)).toBe(false)
  })
})

describe("hafta schedule", () => {
  const context = haftaContext()
  const clubs = readClubNames()
  const fixtures = readFixtures()
  const schedule = readSchedule<HaftaPuzzle>("hafta")!
  const days = Object.entries(schedule.days).sort(([a], [b]) => a.localeCompare(b))
  const totals = new Map<number, number>()
  for (const fixture of fixtures) totals.set(fixture.season, Math.max(totals.get(fixture.season) ?? 0, fixture.round))

  it("runs every day from 2026-12-08 to at least 2027-12-31", () => {
    expect(schedule.start).toBe("2026-12-08")
    days.forEach(([key], index) => expect(key).toBe(addDays(schedule.start, index)))
    expect(days.at(-1)![0] >= "2027-12-31").toBe(true)
  })

  it("passes the build check", () => {
    for (const [dateKey, entry] of days) expect(haftaCheck(context, clubs, entry), dateKey).toEqual([])
  })

  it("shows every match of a round from 2000/01 on, after round 1, played within a few days", () => {
    for (const [dateKey, entry] of days) {
      const round = fixtures.filter((fixture) => fixture.season === entry.season && fixture.round === entry.round)
      const dates = entry.matches.map((match) => match.date).sort()
      expect(entry.season, dateKey).toBeGreaterThanOrEqual(2000)
      expect(entry.round, dateKey).toBeGreaterThan(1)
      expect(entry.matches.length, dateKey).toBe(round.length)
      expect([9, 10], dateKey).toContain(entry.matches.length)
      expect(dayNumber(dates[0], dates.at(-1)!) - 1, dateKey).toBeLessThanOrEqual(HAFTA_MAX_SPAN_DAYS)
    }
  })

  it("orders positions by points from the matches played before the round", () => {
    for (const [dateKey, entry] of days) {
      const start = entry.matches.map((match) => match.date).sort()[0]
      const points = new Map<number, number>()
      for (const fixture of fixtures.filter((item) => item.season === entry.season && item.date < start)) {
        const [home, away] = fixture.hg > fixture.ag ? [3, 0] : fixture.hg === fixture.ag ? [1, 1] : [0, 3]
        points.set(fixture.home, (points.get(fixture.home) ?? 0) + home)
        points.set(fixture.away, (points.get(fixture.away) ?? 0) + away)
      }
      const teams = entry.matches.flatMap((match) => [match.home, match.away])
      for (const a of teams) {
        expect(a.pos, `${dateKey} ${a.name}`).toBeGreaterThan(0)
        for (const b of teams) {
          if (a.pos! < b.pos!) expect(points.get(a.id) ?? 0, `${dateKey} ${a.name} ${b.name}`).toBeGreaterThanOrEqual(points.get(b.id) ?? 0)
        }
      }
    }
  })

  it("has a big match or is a late round", () => {
    for (const [dateKey, entry] of days) {
      const big = entry.matches.some((match) => haftaBig(match.home.id, entry.season) && haftaBig(match.away.id, entry.season))
      expect(big || entry.round > totals.get(entry.season)! - HAFTA_LATE_ROUNDS, dateKey).toBe(true)
    }
  })

  it(`has no repeat and a ${HAFTA_SEASON_GAP_DAYS}-day season gap up to 2027-12-31`, () => {
    const first = days.filter(([dateKey]) => dateKey <= "2027-12-31")
    expect(new Set(first.map(([, entry]) => haftaKey(entry))).size).toBe(first.length)
    expectSpacing(first, HAFTA_SEASON_GAP_DAYS)
  })

  it(`never shows a round again within ${HAFTA_REUSE_DAYS} days or a season within ${Math.min(...HAFTA_FALLBACK_GAPS)}`, () => {
    expectSpacing(days, Math.min(...HAFTA_FALLBACK_GAPS))
  })

  it("spreads rounds evenly over the seasons", () => {
    const rounds = new Map<number, Set<string>>()
    for (const [, entry] of days) rounds.set(entry.season, (rounds.get(entry.season) ?? new Set()).add(haftaKey(entry)))
    const most = Math.max(...[...rounds.values()].map((set) => set.size))
    for (let season = 2000; season <= 2025; season += 1) {
      const all = context.candidates.filter((entry) => entry.season === season).length
      const count = rounds.get(season)?.size ?? 0
      expect(count === all || count >= most - 1, String(season)).toBe(true)
    }
  })

  it("extends to 2029-12-31, reusing rounds after a year", () => {
    const until = "2029-12-31"
    const extended = { ...schedule.days, ...planHafta(context, clubs, schedule.days, addDays(days.at(-1)![0], 1), until) }
    const all = Object.entries(extended).sort(([a], [b]) => a.localeCompare(b))
    expect(all.at(-1)![0]).toBe(until)
    for (const [dateKey, entry] of days) expect(extended[dateKey], dateKey).toEqual(entry)
    for (const [dateKey, entry] of all) expect(haftaCheck(context, clubs, entry), dateKey).toEqual([])
    expect(new Set(all.map(([, entry]) => haftaKey(entry))).size).toBe(context.candidates.length)
    expectSpacing(all, Math.min(...HAFTA_FALLBACK_GAPS))
  })
})

function expectSpacing(days: Array<[string, HaftaPuzzle]>, seasonGap: number) {
  const season = new Map<number, string>()
  const round = new Map<string, string>()
  for (const [dateKey, entry] of days) {
    const before = season.get(entry.season)
    if (before) expect(dayNumber(before, dateKey) - 1, `${dateKey} ${entry.season}`).toBeGreaterThanOrEqual(seasonGap)
    const shown = round.get(haftaKey(entry))
    if (shown) expect(dayNumber(shown, dateKey) - 1, `${dateKey} ${haftaKey(entry)}`).toBeGreaterThan(HAFTA_REUSE_DAYS)
    season.set(entry.season, dateKey)
    round.set(haftaKey(entry), dateKey)
  }
}
