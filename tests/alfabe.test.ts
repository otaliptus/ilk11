import { describe, expect, it } from "vitest"
import {
  ALFABE_SECONDS,
  type AlfabeState,
  alfabeDisableTimer,
  alfabeFilled,
  alfabeFinished,
  alfabeGuess,
  alfabeInitialState,
  alfabeSecondsLeft,
  alfabeShareText,
  alfabeStart,
  alfabeStop,
  nameLetters,
  surnameLetter,
} from "@/lib/games/alfabe"
import { formatScore } from "@/lib/games/meta"
import type { AlfabePuzzle } from "@/lib/games/types"
import {
  ALFABE_BIG_CLUBS,
  ALFABE_CLUB_GAP_DAYS,
  ALFABE_TOP_CLUBS,
  alfabeCheck,
  alfabeContext,
  alfabeFresh,
} from "@/pipeline/games/alfabe"
import { loadDataset, withCup } from "@/pipeline/games/dataset"
import { addDays, readSchedule } from "@/pipeline/games/schedule-file"

const LETTERS = "ABCDEFGHIK".split("")

function puzzle(): AlfabePuzzle {
  return {
    club: { id: 1, name: "Kulüp" },
    letters: LETTERS.map((letter, index) => ({ letter, ids: [index + 1], examples: [] })),
  }
}

const T0 = 1_000_000

function started(): AlfabeState {
  return alfabeStart(alfabeInitialState(), T0)
}

function guess(entry: AlfabePuzzle, state: AlfabeState, index: number, id: number, name: string, now = T0 + 1000) {
  return alfabeGuess(entry, state, index, { id, name }, now)
}

describe("alfabe", () => {
  it("takes the first letter of the last word, folded to A–Z", () => {
    expect(surnameLetter("Alex")).toBe("A")
    expect(surnameLetter("Arda Turan")).toBe("T")
    expect(surnameLetter("Robin van Persie")).toBe("P")
    expect(surnameLetter("Colin Kazım-Richards")).toBe("K")
    expect(surnameLetter("Samuel Eto'o")).toBe("E")
    expect(surnameLetter("Dame N'Doye")).toBe("N")
    expect(surnameLetter("Silviu Lung Jr.")).toBe("L")
    expect(surnameLetter("Hakan Şükür")).toBe("S")
    expect(surnameLetter("Selçuk İnan")).toBe("I")
    expect(surnameLetter("Mesut Özil")).toBe("O")
    expect(surnameLetter("Hakan Ünsal")).toBe("U")
    expect(surnameLetter("Emre Çolak")).toBe("C")
  })

  it("counts first names too", () => {
    expect(nameLetters("Arda Turan")).toEqual(["A", "T"])
    expect(nameLetters("Alex")).toEqual(["A"])
  })

  it("counts middle names but not particles", () => {
    expect(nameLetters("İrfan Can Kahveci")).toEqual(["I", "C", "K"])
    expect(nameLetters("Robin van Persie")).toEqual(["R", "P"])
    expect(nameLetters("Alex de Souza")).toEqual(["A", "S"])
    expect(nameLetters("Silviu Lung Jr.")).toEqual(["S", "L"])
    expect(nameLetters("Ben Rienstra")).toEqual(["B", "R"])
  })

  it("fills letters while the clock runs and says why a guess is wrong", () => {
    const entry = puzzle()
    expect(guess(entry, alfabeInitialState(), 0, 1, "Ali Arslan").result).toBe("over")
    let outcome = guess(entry, started(), 0, 1, "Ali Arslan")
    expect(outcome.result).toBe("correct")
    expect(alfabeFilled(outcome.state)).toBe(1)
    outcome = guess(entry, outcome.state, 1, 50, "Can Demir")
    expect(outcome.result).toBe("letter")
    outcome = guess(entry, outcome.state, 1, 51, "Can Bayram")
    expect(outcome.result).toBe("club")
    expect(alfabeFinished(outcome.state, T0 + 5000)).toBe(false)
    expect(alfabeShareText(outcome.state, 4, "https://x/alfabe")).toBe(
      ["Alfabe #4", "1/10", "🟩⬜⬜⬜⬜⬜⬜⬜⬜⬜", "https://x/alfabe"].join("\n")
    )
    expect(formatScore("alfabe", 7)).toBe("7/10")
  })

  it("ends when the time runs out", () => {
    const entry = puzzle()
    const state = started()
    expect(alfabeSecondsLeft(alfabeInitialState(), T0)).toBe(ALFABE_SECONDS)
    expect(alfabeSecondsLeft(state, T0 + 30_500)).toBe(ALFABE_SECONDS - 30)
    expect(alfabeFinished(state, T0 + ALFABE_SECONDS * 1000 - 1)).toBe(false)
    expect(alfabeFinished(state, T0 + ALFABE_SECONDS * 1000)).toBe(true)
    expect(guess(entry, state, 0, 1, "Ali Arslan", T0 + ALFABE_SECONDS * 1000).result).toBe("over")
    expect(alfabeStart(state, T0 + 5000)).toBe(state)
  })

  it("ignores a filled letter and a player already used", () => {
    const entry = puzzle()
    const state = guess(entry, started(), 0, 1, "Ali Arslan").state
    expect(guess(entry, state, 0, 1, "Ali Arslan")).toEqual({ state, result: "filled" })
    expect(guess(entry, state, 1, 1, "Ali Arslan")).toEqual({ state, result: "duplicate" })
  })

  it("ends when every letter is filled or the player stops", () => {
    const entry = puzzle()
    expect(alfabeStop(alfabeInitialState(), T0)).toEqual(alfabeInitialState())
    const one = guess(entry, started(), 3, 4, "Deniz Demir").state
    const stopped = alfabeStop(one, T0 + 2000)
    expect(alfabeFinished(stopped, T0 + 2000)).toBe(true)
    expect(guess(entry, stopped, 0, 1, "Ali Arslan").result).toBe("over")
    const full = LETTERS.reduce((state, letter, index) => guess(entry, state, index, index + 1, `X ${letter}`).state, started())
    expect(alfabeFilled(full)).toBe(10)
    expect(alfabeFinished(full, T0 + 2000)).toBe(true)
    expect(alfabeShareText(full, 1, "u").split("\n")[2]).toBe("🟩".repeat(10))
  })

  it("supports untimed mode from start without expiring on time", () => {
    const entry = puzzle()
    const untimed = alfabeStart(alfabeInitialState(), T0, { untimed: true })
    expect(untimed.untimed).toBe(true)
    expect(alfabeStart(untimed, T0 + 5000)).toBe(untimed)

    const wayLater = T0 + ALFABE_SECONDS * 1000 * 10
    expect(alfabeFinished(untimed, wayLater)).toBe(false)
    const outcome = guess(entry, untimed, 0, 1, "Ali Arslan", wayLater)
    expect(outcome.result).toBe("correct")
    expect(alfabeFilled(outcome.state)).toBe(1)
    expect(alfabeShareText(outcome.state, 4, "https://x/alfabe")).toBe(
      ["Alfabe #4 (Süresiz)", "1/10", "🟩⬜⬜⬜⬜⬜⬜⬜⬜⬜", "https://x/alfabe"].join("\n")
    )

    const stopped = alfabeStop(outcome.state, wayLater + 1000)
    expect(alfabeFinished(stopped, wayLater + 1000)).toBe(true)
    expect(guess(entry, stopped, 1, 2, "Burak B", wayLater + 2000).result).toBe("over")

    const full = LETTERS.reduce(
      (state, letter, index) => guess(entry, state, index, index + 1, `X ${letter}`, wayLater + index * 1000).state,
      untimed
    )
    expect(alfabeFilled(full)).toBe(10)
    expect(alfabeFinished(full, wayLater + 20_000)).toBe(true)
  })

  it("allows disabling the timer mid-round but ignores pre-start or already-finished rounds", () => {
    const entry = puzzle()
    expect(alfabeDisableTimer(alfabeInitialState(), T0)).toEqual(alfabeInitialState())

    const timed = started()
    const switched = alfabeDisableTimer(timed, T0 + 30_000)
    expect(switched.untimed).toBe(true)
    expect(alfabeDisableTimer(switched, T0 + 40_000)).toBe(switched)

    const afterDeadline = T0 + ALFABE_SECONDS * 1000 + 60_000
    expect(alfabeFinished(switched, afterDeadline)).toBe(false)
    expect(guess(entry, switched, 0, 1, "Ali Arslan", afterDeadline).result).toBe("correct")
    expect(alfabeShareText(switched, 7, "u").split("\n")[0]).toBe("Alfabe #7 (Süresiz)")

    // Once a timed round has already expired, disabling the timer cannot reopen it.
    const expiredAt = T0 + ALFABE_SECONDS * 1000
    expect(alfabeDisableTimer(timed, expiredAt)).toBe(timed)
    expect(alfabeFinished(alfabeDisableTimer(timed, expiredAt), expiredAt)).toBe(true)

    // Already stopped or completed rounds ignore disableTimer.
    const stopped = alfabeStop(timed, T0 + 10_000)
    expect(alfabeDisableTimer(stopped, T0 + 11_000)).toBe(stopped)
  })

  it("treats legacy saved states without untimed as timed rounds", () => {
    const legacy: AlfabeState = {
      cells: Array.from({ length: 10 }, () => null),
      wrong: 0,
      stopped: false,
      startedAt: T0,
    }
    expect(alfabeFinished(legacy, T0 + ALFABE_SECONDS * 1000 - 1)).toBe(false)
    expect(alfabeFinished(legacy, T0 + ALFABE_SECONDS * 1000)).toBe(true)
    expect(alfabeShareText(legacy, 9, "u").split("\n")[0]).toBe("Alfabe #9")
  })
})

describe("alfabe schedule", () => {
  const data = loadDataset()
  const everyone = withCup(loadDataset(0))
  const context = alfabeContext(data, everyone)
  const schedule = readSchedule<AlfabePuzzle>("alfabe")!
  const days = Object.entries(schedule.days)

  it("uses the big clubs and clubs with 12+ seasons", () => {
    const clubs = context.tables.map((table) => table.club)
    for (const club of ALFABE_BIG_CLUBS) expect(clubs).toContain(club)
    expect(clubs).toHaveLength(16)
  })

  it("runs every day from 2026-12-08 to at least 2027-12-31", () => {
    expect(schedule.start).toBe("2026-12-08")
    days.forEach(([dateKey], index) => expect(dateKey).toBe(addDays(schedule.start, index)))
    expect(days.at(-1)![0] >= "2027-12-31").toBe(true)
  })

  it("matches the data: valid ids, 3 well-known examples a letter, 2–4 hard letters", () => {
    for (const [dateKey, entry] of days) {
      expect([dateKey, alfabeCheck(context, entry)]).toEqual([dateKey, []])
      for (const letter of entry.letters) expect(letter.examples).toHaveLength(3)
    }
  })

  it("accepts every matching name from every recorded season on the scheduled boards", () => {
    const eligible = new Map<string, Set<number>>()
    for (const { club, player, apps } of everyone.stints) {
      if (apps < 1) continue
      for (const letter of nameLetters(everyone.players.get(player)!.name)) {
        const key = `${club}:${letter}`
        if (!eligible.has(key)) eligible.set(key, new Set())
        eligible.get(key)!.add(player)
      }
    }
    for (const [dateKey, entry] of days) {
      const fresh = alfabeFresh(context, entry)
      for (const { letter, ids } of fresh.letters) {
        expect(new Set(ids), `${dateKey} ${letter}`).toEqual(eligible.get(`${entry.club.id}:${letter}`))
      }
    }
  })

  it("accepts Şenol Güneş for Trabzonspor by given name or surname, once per board", () => {
    const puzzle = alfabeFresh(context, schedule.days["2026-12-12"])
    const player = { id: 114619, name: "Şenol Güneş" }
    expect(puzzle.club.id).toBe(449)
    const s = puzzle.letters.findIndex(({ letter }) => letter === "S")
    const g = puzzle.letters.findIndex(({ letter }) => letter === "G")
    const first = alfabeGuess(puzzle, started(), s, player, T0 + 1)
    expect(first.result).toBe("correct")
    expect(alfabeGuess(puzzle, started(), g, player, T0 + 1).result).toBe("correct")
    expect(alfabeGuess(puzzle, first.state, g, player, T0 + 2).result).toBe("duplicate")
  })

  it("never repeats a club within 7 days or a club with the same letters", () => {
    const sets = new Set<string>()
    days.forEach(([dateKey, entry], index) => {
      for (const [otherKey, other] of days.slice(Math.max(0, index - ALFABE_CLUB_GAP_DAYS), index)) {
        expect(other.club.id === entry.club.id, `${otherKey} ${dateKey}`).toBe(false)
      }
      const key = `${entry.club.id}:${entry.letters.map((letter) => letter.letter).join("")}`
      expect(sets.has(key), dateKey).toBe(false)
      sets.add(key)
    })
    expect(ALFABE_CLUB_GAP_DAYS).toBe(7)
  })

  it("puts Galatasaray, Fenerbahçe, Beşiktaş or Trabzonspor on every other day", () => {
    days.forEach(([dateKey, entry], index) => expect([dateKey, ALFABE_TOP_CLUBS.includes(entry.club.id)]).toEqual([dateKey, index % 2 === 0]))
  })

  it("adds players who played for the club after the puzzle was made", () => {
    const entry = alfabeFresh(context, days[0][1])
    const trimmed = { ...entry, letters: entry.letters.map((letter) => ({ ...letter, ids: letter.ids.slice(1) })) }
    expect(alfabeCheck(context, trimmed)).toEqual([])
    expect(alfabeFresh(context, trimmed).letters.map((letter) => letter.ids)).toEqual(entry.letters.map((letter) => letter.ids))
  })
})
