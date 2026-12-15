import { describe, expect, it } from "vitest"
import { ILK10_QUESTIONS } from "@/data/ilk10-questions"
import {
  applyIlk10Guess,
  buildIlk10ShareText,
  createInitialIlk10State,
  getIlk10Board,
  getLiveIlk10QuestionsForDate,
  getIlk10Candidates,
  getIlk10MissDetails,
  getIlk10QuestionCacheToken,
  getRemainingLives,
  isIlk10Finished,
  isIlk10Solved,
  normalizeIlk10Answer,
  rehydrateIlk10State,
} from "@/lib/ilk10"
import { teamTopTen, topTen } from "@/pipeline/ilk10/common"
import type { Ilk10Question, Ilk10StoredState } from "@/types/ilk10"

const question = (id: string) => ILK10_QUESTIONS.find((item) => item.id === id)!
const kartal = question("verified-under-coach-goals-under-kartal")
const kocaman = question("verified-under-coach-goals-under-kocaman")
const initial = createInitialIlk10State

function play(q: Ilk10Question, guesses: string[]) {
  return guesses.reduce((state, guess) => applyIlk10Guess(q, state, guess).nextState, initial())
}

describe("İlk 10 cutoff ties", () => {
  it("uses the guessed names and allows all orders, including a displaced default answer", () => {
    const candidates = getIlk10Candidates(kocaman.answers).slice(8)
    expect(candidates.map((c) => c.value)).toEqual(["Dimitar Rangelov", "Miroslav Stoch", "Semih Şentürk", "Elvir Bolić"])
    for (const a of candidates) {
      for (const b of candidates.filter((candidate) => candidate !== a)) {
        const state = play(kocaman, [a.value, b.value])
        expect(state.foundIndexes).toEqual([8, 9])
        const { slots, otherAnswers } = getIlk10Board(kocaman.answers, state)
        expect(new Set(slots.slice(8))).toEqual(new Set([a, b]))
        expect(new Set([...slots.slice(8), ...otherAnswers])).toEqual(new Set(candidates))
        expect(rehydrateIlk10State(kocaman, state)).toEqual(state)
        for (const c of otherAnswers) {
          expect(applyIlk10Guess(kocaman, state, c.value)).toMatchObject({ status: "cutoff-full", nextState: state })
        }
        expect(applyIlk10Guess(kocaman, state, "Cristian").status).toBe("incorrect")
      }
    }
  })

  it("does not charge a life or score again for a different spelling of the same player", () => {
    const state = play(kocaman, ["Senturk"])
    expect(state.foundIndexes).toHaveLength(1)
    expect(applyIlk10Guess(kocaman, state, "Semih Şentürk")).toMatchObject({ status: "duplicate", nextState: state })
    expect(applyIlk10Guess(kartal, play(kartal, ["Džeko"]), "Edin Dzeko").status).toBe("duplicate")
    expect(applyIlk10Guess(kartal, initial(), "Dzeko", new Date(), "player:different").status).toBe("incorrect")
  })

  it("counts alternate registry entries for the same player just once", () => {
    const q = question("verified-seasonal-topscorers-2024-25")
    const first = applyIlk10Guess(q, initial(), "Mame Thiam", undefined, "player:tm-historical-163053-mame-thiam")
    expect(first.status).toBe("correct")
    const other = applyIlk10Guess(q, first.nextState, "Mame Baba Thiam", undefined, "player:fbref-ec304819-mame-baba-thiam")
    expect(other).toMatchObject({ status: "duplicate", nextState: first.nextState })
  })

  it("restores the selected club when older saves used a single label for a whole tie", () => {
    const cup = question("turkish-cup-winning-teams")
    const old = play(cup, ["Sivasspor"])
    old.guessEvents[0].entityId = "team:AKHISARSPOR"
    const state = rehydrateIlk10State(cup, old)
    expect(getIlk10Board(cup.answers, state).slots[9].value).toBe("Akhisarspor")
    expect(applyIlk10Guess(cup, state, "Akhisarspor").status).toBe("duplicate")
    expect(applyIlk10Guess(cup, state, "Sivasspor").status).toBe("cutoff-full")
  })

  it("keeps every eligible answer individually playable, with at most ten points on every board", () => {
    for (const q of ILK10_QUESTIONS.filter((q) => q.status === "live" || q.answers.some((a) => a.cutoffAlternatives))) {
      const candidates = getIlk10Candidates(q.answers)
      const firstTied = q.answers.findIndex((a) => a.cutoffAlternatives?.length)
      expect(q.answers, q.id).toHaveLength(10)
      expect(new Set(candidates.map((c) => normalizeIlk10Answer(c.value))).size, q.id).toBe(candidates.length)
      for (const candidate of candidates) {
        const outcome = applyIlk10Guess(q, initial(), candidate.value, new Date(), candidate.entityId)
        expect(outcome.status, q.id + " " + candidate.value).toBe("correct")
        expect(getIlk10Board(q.answers, outcome.nextState).slots[outcome.guessEvent!.answerIndex!]).toBe(candidate)
      }
      if (firstTied >= 0) {
        // A season or club can be appended after the numeric score.
        const stat = (label?: string) => label?.split(" (")[0]
        for (const a of candidates.slice(firstTied)) expect(stat(a.scoreLabel), q.id).toBe(stat(q.answers[9].scoreLabel))
        const changed = structuredClone(q)
        delete changed.answers[firstTied].cutoffAlternatives
        expect(getIlk10QuestionCacheToken(changed)).not.toBe(getIlk10QuestionCacheToken(q))
      }
      const state = play(q, candidates.map((a) => a.value).reverse())
      expect(isIlk10Solved(q, state), q.id).toBe(true)
      expect(state.foundIndexes, q.id).toHaveLength(10)
      expect(state.missCount, q.id).toBe(0)
      expect(buildIlk10ShareText(q, state, 1)).toContain("10/10")
    }
  })

  it("keeps the first ten rows and all values level with the cutoff in both ranking directions", () => {
    const players = getIlk10Candidates(kocaman.answers).map((a, i) => ({
      id: a.value === "Alex de Souza" ? 18537 : Number(a.entityId!.match(/-(\d+)-/)![1]),
      name: a.value,
      value: Math.min(i, 8),
      score: String(Math.min(i, 8)),
    }))
    const ascending = topTen([...players, { ...players[0], value: 9 }], "player", { order: "asc" })!
    expect(ascending).toHaveLength(10)
    expect(ascending[8].cutoffAlternatives?.map((a) => a.value)).toEqual(["Semih Şentürk", "Elvir Bolić"])
    const clubs = getIlk10Candidates(question("turkish-cup-winning-teams").answers)
    const descending = teamTopTen(clubs.map((a) => ({
      name: a.value, value: parseInt(a.scoreLabel!, 10), score: a.scoreLabel!,
    })))!
    expect(descending).toHaveLength(10)
    expect(getIlk10Candidates(descending)).toHaveLength(clubs.length)
    expect(descending[9].cutoffAlternatives).toHaveLength(6)
  })
})

describe("2026/27 updates", () => {
  const featured = question("verified-seasonal-topscorers-2026-27")

  it("features the 15-round snapshot for one Istanbul day only", () => {
    const active = (iso: string) => getLiveIlk10QuestionsForDate(ILK10_QUESTIONS, new Date(iso)).includes(featured)
    expect(active("2026-12-15T20:59:59Z")).toBe(false)
    expect(active("2026-12-15T21:00:00Z")).toBe(true)
    expect(active("2026-12-16T20:59:59Z")).toBe(true)
    expect(active("2026-12-16T21:00:00Z")).toBe(false)
  })

  it("accepts every scorer in the top ten and gives the right goals to namesakes", () => {
    const all = [...featured.answers, ...featured.belowCutoff!.entries]
    expect(new Set(all.map((row) => row.entityId)).size).toBe(163)
    expect(all.reduce((sum, row) => sum + parseInt(row.scoreLabel!, 10), 0)).toBe(403)
    const result = featured.answers.reduce((state, row) =>
      applyIlk10Guess(featured, state, row.value, new Date(), row.entityId).nextState, initial())
    expect(isIlk10Solved(featured, result)).toBe(true)
    for (const [id, label] of [["player:tm-1053933", "2 gol"], ["player:tm-520491-ruan", "0 gol"]]) {
      const miss = applyIlk10Guess(featured, initial(), "Ruan", new Date(), id)
      expect(getIlk10MissDetails(featured, miss.guessEvent!)?.scoreLabel).toBe(label)
    }
  })

  it("counts both October derby goals and preserves the three-goal tie", () => {
    const derby = question("fb-gs-derby-scorers-since-2000")
    const players = getIlk10Candidates(derby.answers)
    expect(players.find((entry) => entry.value === "Victor Osimhen")?.scoreLabel).toBe("5 gol")
    expect(players.filter((entry) => entry.scoreLabel === "3 gol")).toHaveLength(7)
    expect(play(derby, ["Osimhen", "Sneijder"]).foundIndexes).toHaveLength(2)
  })
})

describe("İsmail Kartal daily corrections", () => {
  const saved = (guesses: string[]): Ilk10StoredState => ({
    foundIndexes: [0],
    missCount: guesses.length - 1,
    guessEvents: guesses.map((guess, index) => ({
      guess,
      normalizedGuess: normalizeIlk10Answer(guess),
      entityId: guess === "Michy Batshuayi" ? "player:tm-179184-michy-batshuayi" : undefined,
      correct: guess === "Edin Džeko",
      answerIndex: guess === "Edin Džeko" ? 0 : undefined,
      timestamp: new Date(2026, 11, 13, 1, index).toISOString(),
    })),
  })

  it("counts the 2026/27 league games once and keeps below-cutoff totals separate from answers", () => {
    expect(kartal.prompt).toContain("2026/27")
    expect(kartal.answers[1]).toMatchObject({ value: "İrfan Can Kahveci", scoreLabel: "18 gol" })
    const otherScorers = kartal.belowCutoff!.entries
    expect(otherScorers).toHaveLength(76)
    expect(getIlk10Candidates(kartal.answers)).toHaveLength(10)
    for (const player of otherScorers) {
      expect(parseInt(player.scoreLabel!, 10)).toBeLessThan(8)
      const result = applyIlk10Guess(kartal, initial(), player.value, undefined, player.entityId)
      expect(result.status, player.value).toBe("incorrect")
      expect(getRemainingLives(result.nextState)).toBe(4)
      expect(getIlk10MissDetails(kartal, result.guessEvent!)).toMatchObject({
        scoreLabel: player.scoreLabel,
      })
    }
  })

  it("shows a real zero or a missed player's goals, including old guesses without an ID", () => {
    const guesses = ["Anderson Talisca", "Vedat Muriç", "Mason Greenwood", "Enner Valencia", "Nathan Aké"]
    const old = rehydrateIlk10State(kartal, saved(guesses))
    expect(old.guessEvents.map((e) => getIlk10MissDetails(kartal, e)?.scoreLabel)).toEqual([
      "1 gol", "7 gol", "4 gol", "4 gol", "0 gol",
    ])
    const talisca = old.guessEvents[0]
    expect(getIlk10MissDetails(kartal, talisca)).toEqual({ name: "Talisca", scoreLabel: "1 gol" })
    expect(getIlk10MissDetails(kocaman, talisca)).toBeNull()
    expect(getIlk10MissDetails(kartal, play(kartal, ["Edin Džeko"]).guessEvents[0])).toBeNull()
  })

  it("does not charge for the same missed player again after restoring an older name-only guess", () => {
    const restored = rehydrateIlk10State(kartal, saved(["Talisca"]))
    expect(getRemainingLives(restored)).toBe(4)
    expect(applyIlk10Guess(kartal, restored, "Anderson Talisca")).toMatchObject({
      status: "duplicate",
      nextState: restored,
    })
  })

  it("credits the older Kahveci entry on replay and never gives the same player two points", () => {
    const old = saved(["İrfan Kahveci", "İrfan Can Kahveci", "Nihat Kahveci"])
    old.guessEvents[0].entityId = "player:fbref-d2800f47-irfan-kahveci"
    old.guessEvents[1].entityId = kartal.answers[1].entityId
    old.guessEvents[2].entityId = "player:tm-historical-6569-nihat-kahveci"
    const state = rehydrateIlk10State(kartal, old)
    expect(state.foundIndexes).toEqual([1])
    expect(state.guessEvents).toHaveLength(2)
    expect(state.guessEvents[0].entityId).toBe(kartal.answers[1].entityId)
    expect(state.guessEvents[1].guess).toBe("Nihat Kahveci")
    expect(getRemainingLives(state)).toBe(4)
    expect(rehydrateIlk10State(kartal, state)).toEqual(state)
  })

  it("restores Batshuayi's point and life, leaving only Valencia wrong", () => {
    const restored = rehydrateIlk10State(kartal, saved(["Michy Batshuayi", "Enner Valencia", "Edin Džeko"]))
    expect(restored.foundIndexes).toEqual([0, 4])
    expect(getRemainingLives(restored)).toBe(4)
    expect(restored.guessEvents.filter((e) => !e.correct).map((e) => e.guess)).toEqual(["Enner Valencia"])
    expect(kartal.answers[0].scoreLabel).toBe("21 gol")
    expect(kartal.answers[4].scoreLabel).toBe("12 gol")
    expect(kartal.answers.slice(8).map((a) => a.scoreLabel)).toEqual(["8 gol", "8 gol"])
    expect(applyIlk10Guess(kartal, initial(), "Vedat Muriqi").status).toBe("incorrect")
    expect(applyIlk10Guess(kartal, initial(), "Alihan Kubalas").status).toBe("incorrect")
  })

  it("replays guesses by name when a generated suggestion pointed at an old row", () => {
    const old = saved(["Edin Džeko", "Michy Batshuayi"])
    old.guessEvents[0].entityId = `answer:${kartal.id}:4`
    const state = rehydrateIlk10State(kartal, old)
    expect(state.foundIndexes).toEqual([0, 4])
    expect(state.guessEvents[0].entityId).toBeUndefined()
  })

  it("reopens a game that incorrectly ended with a fifth miss, and is stable on reload", () => {
    const old = saved(["Edin Džeko", "Enner Valencia", "A", "B", "C", "Michy Batshuayi"])
    old.completedAt = old.guessEvents[5].timestamp
    expect(isIlk10Finished(kartal, old)).toBe(true)
    const restored = rehydrateIlk10State(kartal, old)
    expect(isIlk10Finished(kartal, restored)).toBe(false)
    expect(restored.completedAt).toBeUndefined()
    expect(getRemainingLives(restored)).toBe(1)
    expect(rehydrateIlk10State(kartal, restored)).toEqual(restored)
  })
})
