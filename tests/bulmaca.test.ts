import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { getTurkeyDateKey } from "@/lib/date"
import {
  BULMACA_MAX_SIZE,
  BULMACA_WORDS,
  type BulmacaState,
  bulmacaCells,
  bulmacaClues,
  bulmacaEntryCell,
  bulmacaErase,
  bulmacaFinished,
  bulmacaInitialState,
  bulmacaLetterRight,
  bulmacaLocked,
  bulmacaNextWord,
  bulmacaNumbers,
  bulmacaReveal,
  bulmacaScore,
  bulmacaShareText,
  bulmacaShown,
  bulmacaStep,
  bulmacaType,
  bulmacaWordAt,
  wordCells,
} from "@/lib/games/bulmaca"
import { eraClubName } from "@/lib/games/club-names"
import { NEW_GAMES, formatScore } from "@/lib/games/meta"
import type { BulmacaPuzzle } from "@/lib/games/types"
import {
  BULMACA_MIN_CROSSINGS,
  BULMACA_REPEAT_DAYS,
  type BulmacaEntry,
  answerKeys,
  bulmacaAnswer,
  bulmacaCheck,
  bulmacaContext,
  bulmacaFresh,
  clubSuffixes,
  factMatches,
  factProblems,
  factText,
  generateBulmaca,
  layoutProblems,
} from "@/pipeline/games/bulmaca"
import { loadDataset, withCup } from "@/pipeline/games/dataset"
import { addDays, readSchedule } from "@/pipeline/games/schedule-file"

// K A R A   1 across KARA, 1 down KOÇ, 2 down ACI; cells are numbered row * 4 + col.
// O · · C
// Ç · · I
const toy: BulmacaPuzzle = {
  rows: 3,
  cols: 4,
  words: [
    { row: 0, col: 0, dir: "across", answer: "KARA", clue: "a", player: 1, name: "Bir Kara" },
    { row: 0, col: 0, dir: "down", answer: "KOÇ", clue: "b", player: 2, name: "İki Koç" },
    { row: 0, col: 3, dir: "down", answer: "ACI", clue: "c", player: 3, name: "Üç Acı" },
  ],
}

function typeWord(puzzle: BulmacaPuzzle, state: BulmacaState, index: number, letters: string): BulmacaState {
  const cells = wordCells(puzzle, puzzle.words[index])
  return [...letters].reduce((next, letter, at) => bulmacaType(puzzle, next, cells[at], letter), state)
}

describe("bulmaca answers", () => {
  it("uses the surname or the only name, in Turkish capitals", () => {
    expect(bulmacaAnswer("Hakan Şükür")).toBe("ŞÜKÜR")
    expect(bulmacaAnswer("Selçuk İnan")).toBe("İNAN")
    expect(bulmacaAnswer("Arda Turan")).toBe("TURAN")
    expect(bulmacaAnswer("Alex")).toBe("ALEX")
    expect(bulmacaAnswer("Bafétimbi Gomis")).toBe("GOMİS")
    expect(bulmacaAnswer("Samuel Eto'o")).toBe("ETOO")
    expect(bulmacaAnswer("Silviu Lung Jr.")).toBe("LUNG")
    expect(bulmacaAnswer("Gökhan Zan")).toBe("ZAN")
  })

  it("skips particles, hyphens and lengths outside 3–8", () => {
    expect(bulmacaAnswer("Manuel da Costa")).toBeNull()
    expect(bulmacaAnswer("Rick van Drongelen")).toBeNull()
    expect(bulmacaAnswer("Abdelzaher El Saka")).toBeNull()
    expect(bulmacaAnswer("Colin Kazım-Richards")).toBeNull()
    expect(bulmacaAnswer("Emre Belözoğlu")).toBeNull()
    expect(bulmacaAnswer("Orhan Ak")).toBeNull()
  })

  it("lists every string a solver could enter for a player", () => {
    expect(answerKeys("Manuel da Costa").sort()).toEqual(["COSTA", "DACOSTA"])
    expect(answerKeys("Colin Kazım-Richards").sort()).toEqual(["KAZIM", "KAZIMRICHARDS", "RICHARDS"])
    expect(answerKeys("Hakan Şükür")).toEqual(["SUKUR"])
  })

  it("has genitive and locative endings for every club name", () => {
    const clubs = JSON.parse(fs.readFileSync(path.join(__dirname, "../data/superlig/clubs.json"), "utf8")) as Record<string, { name: string }>
    const names = new Set(Object.values(clubs).map((club) => club.name))
    for (const id of Object.keys(clubs)) {
      for (let season = 1985; season <= 2030; season += 1) {
        const era = eraClubName(Number(id), season)
        if (era) names.add(era)
      }
    }
    for (const name of names) expect(clubSuffixes(name), name).not.toBeNull()
    expect(clubSuffixes("Beşiktaş")).toEqual(["'ın", "'ta"])
    expect(clubSuffixes("Ankaragücü")).toEqual(["'nün", "'nde"])
    expect(clubSuffixes("Trabzonspor")).toEqual(["'un", "'da"])
  })
})

describe("bulmaca play", () => {
  it("numbers starting cells in reading order and lists clues by direction", () => {
    expect(bulmacaNumbers(toy)).toEqual([1, 1, 2])
    expect(bulmacaClues(toy, "across")).toEqual([0])
    expect(bulmacaClues(toy, "down")).toEqual([1, 2])
    const cells = bulmacaCells(toy)
    expect(cells.get(0)).toEqual({ letter: "K", across: 0, down: 1 })
    expect(cells.get(8)?.letter).toBe("C")
    expect(cells.get(3)).toEqual({ letter: "A", across: 0, down: 2 })
  })

  it("works in A–Z only, solves and locks words", () => {
    let state = typeWord(toy, bulmacaInitialState(), 1, "koc")
    expect(state.solved).toEqual([1])
    expect(bulmacaLocked(toy, state).has(4)).toBe(true)
    // Locked cells keep their letter.
    expect(bulmacaType(toy, state, 4, "X")).toBe(state)
    expect(bulmacaErase(toy, state, 4)).toBe(state)
    expect(bulmacaShown(bulmacaCells(toy), state, 8, bulmacaLocked(toy, state))).toBe("C")
    state = typeWord(toy, state, 0, "kara")
    expect(state.solved).toEqual([1, 0])
    state = typeWord(toy, state, 2, "AÇİ")
    expect(state.solved).toEqual([1, 0, 2])
    expect(bulmacaFinished(toy, state)).toBe(true)
    expect(bulmacaScore(state)).toBe(3)
  })

  it("ignores keys that are not letters and lets unsolved cells be erased", () => {
    const state = bulmacaType(toy, bulmacaInitialState(), 3, "ş")
    expect(state.letters[3]).toBe("S")
    // Turkish letters saved before the switch to A–Z show folded.
    expect(bulmacaShown(bulmacaCells(toy), { ...state, letters: { 3: "Ş" } }, 3, new Set())).toBe("S")
    expect(bulmacaType(toy, state, 3, "1")).toBe(state)
    expect(bulmacaType(toy, state, 5, "A")).toBe(state)
    expect(bulmacaErase(toy, state, 3).letters).toEqual({})
  })

  it("reveals the rest on Bitir, marks right letters and scores only what was solved", () => {
    const solved = typeWord(toy, bulmacaInitialState(), 0, "KARA")
    const revealed = bulmacaReveal(toy, solved)
    expect(bulmacaFinished(toy, revealed)).toBe(true)
    expect(bulmacaScore(revealed)).toBe(1)
    expect(bulmacaShown(bulmacaCells(toy), revealed, 8, bulmacaLocked(toy, revealed))).toBe("C")
    expect(bulmacaType(toy, revealed, 4, "O")).toBe(revealed)
    expect(bulmacaShareText(toy, revealed, 7, "u")).toBe("Bulmaca #7\n1/3\n🟩⬜⬜\nu")
    const cells = bulmacaCells(toy)
    const partial = bulmacaReveal(toy, { ...bulmacaInitialState(), letters: { 4: "o", 8: "X" } })
    expect(bulmacaLetterRight(cells, partial, 4)).toBe(true)
    expect(bulmacaLetterRight(cells, partial, 8)).toBe(false)
    expect(bulmacaLetterRight(cells, partial, 0)).toBe(false)
  })

  it("moves through words, skipping locked cells", () => {
    const cells = bulmacaCells(toy)
    expect(bulmacaWordAt(cells, 0, "down")).toEqual({ index: 1, dir: "down" })
    expect(bulmacaWordAt(cells, 1, "down")).toEqual({ index: 0, dir: "across" })
    const state = typeWord(toy, bulmacaInitialState(), 2, "ACI")
    const locked = bulmacaLocked(toy, state)
    expect(bulmacaStep(toy, 0, 2, 1, locked)).toBeNull()
    expect(bulmacaStep(toy, 0, 3, -1, locked)).toBe(2)
    expect(bulmacaEntryCell(toy, state, 0, locked)).toBe(0)
    expect(bulmacaNextWord(toy, state, 0)).toBe(1)
    expect(bulmacaNextWord(toy, state, 1)).toBe(0)
    expect(bulmacaNextWord(toy, bulmacaInitialState(), -1)).toBe(0)
  })

  it("is scored out of 8", () => {
    expect(NEW_GAMES.bulmaca.maxScore).toBe(BULMACA_WORDS)
    expect(formatScore("bulmaca", 6)).toBe("6/8")
  })
})

describe("bulmaca grids", () => {
  const word = (row: number, col: number, dir: "across" | "down", answer: string) => ({ row, col, dir, answer })

  it("finds stray letters, clashes and loose words", () => {
    const grid = [word(0, 0, "across", "KARA"), word(0, 0, "down", "KOÇ"), word(0, 3, "down", "ACI")]
    expect(layoutProblems(3, 4, grid).filter((problem) => !/words|crossings|lengths/.test(problem))).toEqual([])
    expect(layoutProblems(3, 4, [...grid.slice(0, 2), word(0, 3, "down", "BCI")]).some((problem) => problem.includes("clashes"))).toBe(true)
    // ACI one column left touches KOÇ's column through stray two-letter runs.
    const touching = layoutProblems(3, 4, [word(0, 0, "across", "KARA"), word(0, 0, "down", "KOÇ"), word(0, 1, "down", "ACI")])
    expect(touching.some((problem) => problem.startsWith("stray"))).toBe(true)
    const loose = layoutProblems(4, 4, [word(0, 0, "across", "KARA"), word(0, 0, "down", "KOÇ"), word(3, 2, "across", "AS")])
    expect(loose).toContain("not connected")
  })
})

describe("bulmaca schedule", () => {
  const schedule = readSchedule<BulmacaEntry>("bulmaca")!
  const entries = Object.entries(schedule.days).sort(([a], [b]) => a.localeCompare(b))
  const everyone = loadDataset(0)
  const context = bulmacaContext(loadDataset(), everyone, withCup(everyone))
  const today = getTurkeyDateKey(new Date())

  it("runs every day from 2026-12-09 to at least 2027-12-31", () => {
    expect(schedule.start).toBe("2026-12-09")
    entries.forEach(([key], index) => expect(key).toBe(addDays(schedule.start, index)))
    expect(entries.at(-1)![0] >= "2027-12-31").toBe(true)
  })

  it("has valid grids and no answer twice within the repeat window", () => {
    for (const [key, entry] of entries) {
      expect(bulmacaCheck(context, key, entry, schedule.days, false), key).toEqual([])
      expect(entry.rows <= BULMACA_MAX_SIZE && entry.cols <= BULMACA_MAX_SIZE).toBe(true)
      const cells = bulmacaCells(bulmacaFresh(entry))
      const crossings = [...cells.values()].filter((cell) => cell.across !== undefined && cell.down !== undefined).length
      expect(crossings).toBeGreaterThanOrEqual(BULMACA_MIN_CROSSINGS)
    }
    expect(BULMACA_REPEAT_DAYS).toBeGreaterThanOrEqual(40)
  })

  it("has true clues with one answer of their length from today on", () => {
    for (const [key, entry] of entries) {
      if (key < today) continue
      expect(bulmacaCheck(context, key, entry, schedule.days, true), key).toEqual([])
    }
  })

  it("checks Cup-only alternatives for squad clues without adding them to league stat tables", () => {
    // Lincoln played a Cup match for Fenerbahçe in 2023/24. This clue alone cannot distinguish him from Fred.
    const players = factMatches(context, { kind: "squad", club: 36, season: 2023, nat: "Brazil", group: 2 })
    expect(players).toContain(351738)
    expect(context.everyone.byPlayer.get(351738)?.some((s) => s.club === 36 && s.season === 2023)).toBe(false)
  })

  it("varies clue kinds within a day", () => {
    for (const [, entry] of entries) expect(new Set(entry.words.map((word) => word.fact.kind)).size).toBeGreaterThanOrEqual(2)
  })

  it("publishes the puzzle without the facts", () => {
    const [, entry] = entries[0]
    const published = bulmacaFresh(entry)
    expect(published.words).toHaveLength(BULMACA_WORDS)
    expect(published.words.every((word) => !("fact" in word))).toBe(true)
  })

  it("is deterministic and catches a clue that fits two answers", () => {
    const days = Object.fromEntries(entries.slice(0, 3))
    const date = addDays(entries[2][0], 1)
    const made = generateBulmaca(context, date, days)
    expect(generateBulmaca(context, date, days)).toEqual(made)
    expect(bulmacaCheck(context, date, made, days, true)).toEqual([])
    const word = made.words[0]
    expect(factText(context, word.fact, word.player)).toBe(word.clue)
    expect(factMatches(context, word.fact)).toContain(word.player)
    expect(factProblems(context, { kind: "number", club: 141, season: 2000, number: 0 }, word.player, word.answer)).toContain(
      "does not fit the player"
    )
    // Erzurumspor's 24 in 2000/01 was worn by Vanja Grubac, Mustafa Acar and Aydın Oğuzay: GRUBAC and OGUZAY have
    // the same length.
    const grubac = [...context.everyone.players].find(([, player]) => player.name === "Vanja Grubac")![0]
    const problems = factProblems(context, { kind: "number", club: 1766, season: 2000, number: 24 }, grubac, "GRUBAC")
    expect(problems.some((problem) => problem.includes("OGUZAY"))).toBe(true)
  })
})
