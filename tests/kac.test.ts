import { describe, expect, it } from "vitest"
import { getTurkeyDateKey } from "@/lib/date"
import { STATS_THROUGH } from "@/lib/games/season"
import { kacFinished, kacGuess, kacInitialState, kacMark, kacScore, kacShareText } from "@/lib/games/kac"
import type { KacPuzzle } from "@/lib/games/types"
import { kacFresh, kacPool, readKacSources } from "@/pipeline/games/kac"
import { addDays, readSchedule } from "@/pipeline/games/schedule-file"

describe("kac logic", () => {
  it("gives 2 within 5% (at least ±1) and 1 within 15% (at least ±2)", () => {
    expect([78, 86, 77, 87, 70, 94, 69, 95].map((guess) => kacMark(82, guess))).toEqual([2, 2, 1, 1, 1, 1, 0, 0])
    expect([5, 6, 4, 7, 3, 8, 2].map((guess) => kacMark(5, guess))).toEqual([2, 2, 2, 1, 1, 0, 0])
    expect([21, 22, 23, 24].map((guess) => kacMark(20, guess))).toEqual([2, 1, 1, 0])
    expect([78, 79, 86, 87].map((guess) => kacMark(75, guess))).toEqual([2, 1, 1, 0])
    expect([0, 1, 2, 3].map((guess) => kacMark(0, guess))).toEqual([2, 2, 1, 0])
  })

  it("takes five guesses, sums the marks and shares them", () => {
    const puzzle: KacPuzzle = {
      questions: [82, 136, 17, 20, 5].map((answer, index) => ({ id: `q${index}`, text: "t", detail: "", answer, unit: "gol" })),
    }
    let state = kacInitialState()
    for (const guess of [80, 120, 30, 23, 5]) state = kacGuess(puzzle, state, guess)
    expect(kacFinished(puzzle, state)).toBe(true)
    expect(kacGuess(puzzle, state, 1)).toBe(state)
    expect(kacScore(puzzle, state)).toBe(6)
    expect(kacShareText(puzzle, state, 3, "u")).toBe("Kaç #3\n6/10\n🟩🟨🟥🟨🟩\nu")
  })

  it("ignores guesses that are not whole numbers", () => {
    const puzzle: KacPuzzle = { questions: [{ id: "q", text: "t", detail: "", answer: 10, unit: "gol" }] }
    const state = kacInitialState()
    expect(kacGuess(puzzle, state, Number.NaN)).toBe(state)
    expect(kacGuess(puzzle, state, -1)).toBe(state)
    expect(kacGuess(puzzle, state, 2.5)).toBe(state)
  })
})

describe("kac schedule", () => {
  const schedule = readSchedule<KacPuzzle>("kac")!
  const days = Object.entries(schedule.days)
  const questions = days.flatMap(([, entry]) => entry.questions)
  const today = getTurkeyDateKey(new Date())
  const pool = new Map(kacPool(readKacSources(today)).map((q) => [q.id, q]))
  const parts = (id: string) => id.split(":")
  const KINDS: Record<string, string> = {
    club: "club",
    player: "player",
    career: "player",
    season: "fact",
    transfer: "fact",
    derby: "derby",
    shared: "extra",
    coach: "extra",
  }
  const CAPS: Record<string, number> = { club: 1, player: 2, fact: 1, derby: 1, extra: 1 }
  // What two questions of one day may not share: a player, a club season's club, a club pair or a coach.
  const tag = (id: string) => {
    const [type, ...rest] = parts(id)
    if (type === "club") return `c${rest[0]}`
    if (type === "transfer") return `p${rest[1]}`
    if (type === "coach") return `k${rest[0]}`
    if (type === "derby" || type === "shared") return `d${[rest[0], rest[1]].sort().join("-")}`
    return `p${rest[0]}`
  }

  it("runs every day from 2026-12-08 to at least 2027-12-31", () => {
    expect(schedule.start).toBe("2026-12-08")
    days.map(([key]) => key).forEach((key, index) => expect(key).toBe(addDays(schedule.start, index)))
    expect(days.at(-1)![0] >= "2027-12-31").toBe(true)
  })

  it("never repeats a question", () => {
    const ids = questions.map((q) => q.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(new Set(questions.map((q) => q.text)).size).toBe(ids.length)
  })

  it("mixes five questions a day within each kind's cap, nothing shared", () => {
    for (const [, entry] of days) {
      const ids = entry.questions.map((q) => q.id)
      expect(ids).toHaveLength(5)
      const counts: Record<string, number> = {}
      for (const id of ids) counts[KINDS[parts(id)[0]]] = (counts[KINDS[parts(id)[0]]] ?? 0) + 1
      for (const [kind, count] of Object.entries(counts)) expect(count).toBeLessThanOrEqual(CAPS[kind])
      const tags = ids.map(tag)
      expect(new Set(tags).size).toBe(tags.length)
    }
  })

  it("asks in scope", () => {
    for (const q of questions) {
      const [type, ...rest] = parts(q.id)
      expect(KINDS[type]).toBeDefined()
      expect(Number.isInteger(q.answer) && q.answer >= 0).toBe(true)
      if (type === "club") expect(Number(rest[1]) >= 2000 && Number(rest[1]) <= 2025).toBe(true)
      if (type === "club" || type === "derby") expect(q.answer).toBeGreaterThanOrEqual(5)
      if (type === "derby") expect(["2000:2025", "2000:2009", "2010:2019", "2020:2025"]).toContain(`${rest[2]}:${rest[3]}`)
      if (type === "season") expect(q.answer).toBeGreaterThanOrEqual(10)
      if (type === "transfer") expect(q.answer).toBeGreaterThanOrEqual(3)
    }
  })

  it("counts the current derby once, retains the saved ID and leaves past decades closed", () => {
    const id = "derby:141:36:2020:2025:goals"
    const scheduled = questions.find((q) => q.id === id)!
    const fresh = kacFresh(pool, scheduled)
    const games = readKacSources(today).fixtures.filter((game) =>
      game.season >= 2020 && ((game.home === 141 && game.away === 36) || (game.home === 36 && game.away === 141))
    )
    expect(fresh.id).toBe(id)
    expect(fresh.answer).toBe(games.reduce((sum, game) => sum + game.hg + game.ag, 0))
    expect(fresh.text).toContain(STATS_THROUGH)
    const historic = questions.find((q) => q.id === "derby:141:36:2000:2009:goals")!
    expect(kacFresh(pool, historic)).toEqual(historic)
  })

  it("matches the data for upcoming days", () => {
    for (const [dateKey, entry] of days) {
      if (dateKey < today) continue
      for (const scheduled of entry.questions) {
        const q = kacFresh(pool, scheduled)
        expect(q.id).toBe(scheduled.id)
        expect(pool.get(q.id)?.answer, `${dateKey} ${q.id}`).toBe(q.answer)
        expect(pool.get(q.id)?.text, `${dateKey} ${q.id}`).toBe(q.text)
      }
    }
  })
})
