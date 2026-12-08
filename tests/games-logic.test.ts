import { describe, expect, it } from "vitest"
import { foldName, searchKey } from "@/lib/games/normalize"
import { searchPlayers } from "@/lib/games/client"
import { kesisimFinished, kesisimGuess, kesisimInitialState, kesisimShareText } from "@/lib/games/kesisim"
import {
  kariyerFinished,
  kariyerGuess,
  kariyerInitialState,
  kariyerRevealed,
  kariyerScore,
} from "@/lib/games/kariyer"
import { formatScore } from "@/lib/games/meta"
import { hangisiFinished, hangisiPick, hangisiInitialState, hangisiScore } from "@/lib/games/hangisi"
import type { HangisiPuzzle, KariyerPuzzle, KesisimPuzzle } from "@/lib/games/types"

const grid: KesisimPuzzle = {
  rows: [1, 2, 3].map((id) => ({ id, name: `R${id}` })),
  cols: [4, 5, 6].map((id) => ({ id, name: `C${id}` })),
  answers: Array.from({ length: 9 }, (_, index) => [100 + index, 200]),
}

describe("normalize", () => {
  it("folds Turkish and accented letters", () => {
    expect(foldName("Şükür İlhan Ğ ı ö ç")).toBe("SUKUR ILHAN G I O C")
    expect(searchKey("Ümit Karan")).toBe("UMITKARAN")
    expect(searchKey("Jô")).toBe("JO")
  })
})

describe("search", () => {
  const players = [
    { id: 1, name: "Hakan Şükür", hint: "", duplicate: false, key: "HAKANSUKUR", words: ["HAKAN", "SUKUR"] },
    { id: 2, name: "Hakan Çalhanoğlu", hint: "", duplicate: false, key: "HAKANCALHANOGLU", words: ["HAKAN", "CALHANOGLU"] },
    { id: 3, name: "Arda Turan", hint: "", duplicate: false, key: "ARDATURAN", words: ["ARDA", "TURAN"] },
  ]
  it("matches by word prefix and ascii input", () => {
    expect(searchPlayers(players, "sukur").map((p) => p.id)).toEqual([1])
    expect(searchPlayers(players, "hakan").map((p) => p.id)).toEqual([2, 1])
    expect(searchPlayers(players, "a")).toEqual([])
  })
})

describe("kesisim", () => {
  it("fills correct cells, spends a guess on wrong ones, blocks reuse", () => {
    let state = kesisimInitialState()
    let outcome = kesisimGuess(grid, state, 0, { id: 100, name: "A" })
    expect(outcome.result).toBe("correct")
    state = outcome.state
    outcome = kesisimGuess(grid, state, 1, { id: 100, name: "A" })
    expect(outcome.result).toBe("duplicate")
    expect(outcome.state.used).toBe(1)
    outcome = kesisimGuess(grid, state, 1, { id: 999, name: "X" })
    expect(outcome.result).toBe("wrong")
    expect(outcome.state.used).toBe(2)
    expect(outcome.state.cells[1]).toBeNull()
  })

  it("ends after nine guesses", () => {
    let state = kesisimInitialState()
    for (let index = 0; index < 9; index += 1) state = kesisimGuess(grid, state, index, { id: 999 + index, name: "X" }).state
    expect(kesisimFinished(state)).toBe(true)
    expect(kesisimGuess(grid, state, 0, { id: 100, name: "A" }).result).toBe("over")
    expect(kesisimShareText(state, 3, "u").split("\n")[1]).toBe("0/9")
  })
})

describe("kariyer", () => {
  const puzzle: KariyerPuzzle = {
    player: 7,
    name: "P",
    rows: [
      { from: 2001, to: 2003, club: "A", apps: 10, goals: 1 },
      { from: 2003, to: 2005, club: "B", apps: 10, goals: 1 },
      { from: 2005, to: 2007, club: "C", apps: 10, goals: 1 },
    ],
    position: "Kaleci",
    nationality: "Türkiye",
  }

  it("reveals one clue per wrong guess and scores by guesses left", () => {
    let state = kariyerInitialState()
    expect(kariyerRevealed(puzzle, state)).toBe(1)
    state = kariyerGuess(puzzle, state, { player: 1, name: "x" }).state
    expect(kariyerRevealed(puzzle, state)).toBe(2)
    expect(kariyerGuess(puzzle, state, { player: 1, name: "x" }).result).toBe("duplicate")
    state = kariyerGuess(puzzle, state, { player: 7, name: "P" }).state
    expect(kariyerFinished(puzzle, state)).toBe(true)
    expect(kariyerScore(puzzle, state)).toBe(5)
    expect(kariyerRevealed(puzzle, state)).toBe(5)
  })

  it("shows leaderboard scores as guesses used", () => {
    expect(formatScore("kariyer", 5)).toBe("2/6")
    expect(formatScore("kariyer", 0)).toBe("X/6")
    expect(formatScore("hangisi", 7)).toBe("7/10")
  })

  it("fails after six wrong guesses", () => {
    let state = kariyerInitialState()
    for (let id = 1; id <= 6; id += 1) state = kariyerGuess(puzzle, state, { player: id, name: "x" }).state
    expect(kariyerFinished(puzzle, state)).toBe(true)
    expect(kariyerScore(puzzle, state)).toBe(0)
  })
})

describe("hangisi", () => {
  const puzzle: HangisiPuzzle = {
    rounds: [
      { metric: "m", a: { player: 1, name: "a", detail: "", value: 5 }, b: { player: 2, name: "b", detail: "", value: 9 } },
      { metric: "m", a: { player: 3, name: "c", detail: "", value: 7 }, b: { player: 4, name: "d", detail: "", value: 2 } },
    ],
  }

  it("scores picks and stops at the last round", () => {
    let state = hangisiInitialState()
    state = hangisiPick(puzzle, state, "b")
    state = hangisiPick(puzzle, state, "b")
    expect(hangisiFinished(puzzle, state)).toBe(true)
    expect(hangisiScore(puzzle, state)).toBe(1)
    expect(hangisiPick(puzzle, state, "a")).toBe(state)
  })
})
