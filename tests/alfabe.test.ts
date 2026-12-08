import { describe, expect, it } from "vitest"
import {
  ALFABE_LIVES,
  type AlfabeState,
  alfabeFilled,
  alfabeFinished,
  alfabeGuess,
  alfabeInitialState,
  alfabeShareText,
  alfabeStop,
  surnameLetter,
} from "@/lib/games/alfabe"
import { formatScore } from "@/lib/games/meta"
import type { AlfabePuzzle } from "@/lib/games/types"
import {
  ALFABE_BIG_CLUBS,
  ALFABE_CLUB_GAP_DAYS,
  ALFABE_KNOWN_UNTIL,
  ALFABE_TOP_CLUBS,
  alfabeCheck,
  alfabeContext,
  alfabeFresh,
} from "@/pipeline/games/alfabe"
import { loadDataset } from "@/pipeline/games/dataset"
import { addDays, readSchedule } from "@/pipeline/games/schedule-file"

const LETTERS = "ABCDEFGHIK".split("")

function puzzle(): AlfabePuzzle {
  return {
    club: { id: 1, name: "Kulüp" },
    letters: LETTERS.map((letter, index) => ({ letter, ids: [index + 1], examples: [] })),
  }
}

function guess(entry: AlfabePuzzle, state: AlfabeState, index: number, id: number, name: string) {
  return alfabeGuess(entry, state, index, { id, name })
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

  it("fills a letter, takes a life for a wrong letter or club, and ends at the third", () => {
    const entry = puzzle()
    let outcome = guess(entry, alfabeInitialState(), 0, 1, "Ali Arslan")
    expect(outcome.result).toBe("correct")
    expect(alfabeFilled(outcome.state)).toBe(1)
    outcome = guess(entry, outcome.state, 1, 50, "Can Demir")
    expect(outcome.result).toBe("letter")
    outcome = guess(entry, outcome.state, 1, 51, "Can Bayram")
    expect(outcome.result).toBe("club")
    expect(outcome.state.wrong).toBe(2)
    expect(alfabeFinished(outcome.state)).toBe(false)
    outcome = guess(entry, outcome.state, 2, 52, "Can Cem")
    expect(outcome.state.wrong).toBe(ALFABE_LIVES)
    expect(alfabeFinished(outcome.state)).toBe(true)
    expect(guess(entry, outcome.state, 2, 3, "Cem Cin").result).toBe("over")
    expect(alfabeShareText(outcome.state, 4, "https://x/alfabe")).toBe(
      ["Alfabe #4", "1/10", "🟩⬜⬜⬜⬜⬜⬜⬜⬜⬜", "https://x/alfabe"].join("\n")
    )
    expect(formatScore("alfabe", 7)).toBe("7/10")
  })

  it("ignores a filled letter and a player already used without taking a life", () => {
    const entry = puzzle()
    const state = guess(entry, alfabeInitialState(), 0, 1, "Ali Arslan").state
    expect(guess(entry, state, 0, 1, "Ali Arslan")).toEqual({ state, result: "filled" })
    expect(guess(entry, state, 1, 1, "Ali Arslan")).toEqual({ state, result: "duplicate" })
  })

  it("ends when every letter is filled or the player stops", () => {
    const entry = puzzle()
    expect(alfabeStop(alfabeInitialState())).toEqual(alfabeInitialState())
    const one = guess(entry, alfabeInitialState(), 3, 4, "Deniz Demir").state
    const stopped = alfabeStop(one)
    expect(alfabeFinished(stopped)).toBe(true)
    expect(guess(entry, stopped, 0, 1, "Ali Arslan").result).toBe("over")
    const full = LETTERS.reduce((state, letter, index) => guess(entry, state, index, index + 1, `X ${letter}`).state, alfabeInitialState())
    expect(alfabeFilled(full)).toBe(10)
    expect(alfabeFinished(full)).toBe(true)
    expect(alfabeShareText(full, 1, "u").split("\n")[2]).toBe("🟩".repeat(10))
  })
})

describe("alfabe schedule", () => {
  const data = loadDataset()
  const context = alfabeContext(data)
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

  it("lists every player who played for the club in a completed season", () => {
    const done = new Set(data.stints.filter((stint) => stint.season <= ALFABE_KNOWN_UNTIL && stint.apps > 0).map((stint) => `${stint.club}:${stint.player}`))
    for (const [dateKey, entry] of days.filter((_, index) => index % 10 === 0)) {
      const fresh = alfabeFresh(context, entry)
      entry.letters.forEach((letter, index) => {
        const missing = fresh.letters[index].ids.filter((id) => done.has(`${entry.club.id}:${id}`) && !letter.ids.includes(id))
        expect([dateKey, letter.letter, missing]).toEqual([dateKey, letter.letter, []])
      })
    }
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
    const [, entry] = days[0]
    const trimmed = { ...entry, letters: entry.letters.map((letter) => ({ ...letter, ids: letter.ids.slice(1) })) }
    expect(alfabeCheck(context, trimmed)).toEqual([])
    expect(alfabeFresh(context, trimmed).letters.map((letter) => letter.ids)).toEqual(entry.letters.map((letter) => letter.ids))
  })
})
