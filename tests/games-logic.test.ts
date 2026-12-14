import { describe, expect, it } from "vitest"
import { foldName, searchKey } from "@/lib/games/normalize"
import { buildPlayerIndex, searchPlayers } from "@/lib/games/client"
import { kesisimFilled, kesisimFinished, kesisimGiveUp, kesisimGuess, kesisimInitialState, kesisimShareText } from "@/lib/games/kesisim"
import {
  kariyerFinished,
  kariyerGiveUp,
  kariyerGuess,
  kariyerInitialState,
  kariyerRevealed,
  kariyerScore,
  kariyerShareText,
} from "@/lib/games/kariyer"
import { flagCode } from "@/lib/games/flags"
import { formatScore } from "@/lib/games/meta"
import { hangisiFinished, hangisiPick, hangisiInitialState, hangisiScore, hangisiShareText } from "@/lib/games/hangisi"
import {
  hocaClues,
  hocaFinished,
  hocaGiveUp,
  hocaGuess,
  hocaInitialState,
  hocaScore,
  hocaShareText,
} from "@/lib/games/hoca"
import { kimFinished, kimGiveUp, kimGuess, kimInitialState, kimScore } from "@/lib/games/kim"
import type { HangisiPuzzle, HocaPuzzle, KariyerPuzzle, KesisimPuzzle, KimPuzzle, PlayerIndexRow } from "@/lib/games/types"
import { type Dataset, type Stint, playerIndex } from "@/pipeline/games/dataset"
import { coachesAt, matchSeason, parseMatchLabel, surnameMatches } from "@/pipeline/games/hoca"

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

  it("builds a pre-sorted index with Turkish collation, duplicate flags, and order stamps", () => {
    const rows: PlayerIndexRow[] = [
      [1, "Şenol Güneş", ""],
      [2, "Cemil Turan", ""],
      [3, "Çetin Kaya", ""],
      [4, "Serkan Balcı", ""],
      [5, "Ahmet Yılmaz", "2005-2010"],
      [6, "Ahmet Yılmaz", "2018/19"],
      [7, "APOEL", ""],
      [7, "APOEL", "", "APOEL Nicosia"],
    ]
    const index = buildPlayerIndex(rows)
    expect(index.map((p) => p.name)).toEqual([
      "Ahmet Yılmaz",
      "Ahmet Yılmaz",
      "APOEL",
      "APOEL",
      "Cemil Turan",
      "Çetin Kaya",
      "Serkan Balcı",
      "Şenol Güneş",
    ])
    expect(index.map((p) => p.order)).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
    expect(index.filter((p) => p.name === "Ahmet Yılmaz").every((p) => p.duplicate)).toBe(true)
    // Alias rows must not inflate the duplicate count for the canonical name.
    expect(index.filter((p) => p.id === 7).every((p) => p.duplicate)).toBe(false)
    expect(index.find((p) => p.key === "APOELNICOSIA")).toMatchObject({
      id: 7,
      name: "APOEL",
      words: ["APOEL", "NICOSIA"],
    })
  })

  it("preserves 4-bucket ranking, Turkish collation, and cross-rank alias deduplication", () => {
    const rows: PlayerIndexRow[] = [
      [10, "İsmail Kartal", ""],
      [11, "Ilgaz Kaya", ""],
      [20, "Arda", ""], // rank 0 for "arda"
      [21, "Arda Turan", ""], // rank 1 for "arda"
      [22, "Arda Güler", ""], // rank 1 for "arda"
      [23, "Serdar Arda", ""], // rank 2 for "arda"
      [24, "Kardak", ""], // rank 3 for "arda"
      // Alias rows sharing an id across ranks (like teams.json / avrupa-teams.json)
      [30, "Başakşehir / İstanbul BB", ""],
      [30, "İstanbul BB", "Başakşehir"],
      [40, "APOEL", ""],
      [40, "APOEL", "", "APOEL Nicosia"],
      [40, "APOEL", "", "APOEL Lefkoşa"],
    ]
    const index = buildPlayerIndex(rows)

    expect(searchPlayers(index, "arda").map((p) => p.id)).toEqual([20, 22, 21, 23, 24])
    // Respects limit and early-exit across buckets
    expect(searchPlayers(index, "arda", 2).map((p) => p.id)).toEqual([20, 22])
    // Turkish I/İ collation on pre-sorted index
    expect(searchPlayers(index, "il").map((p) => p.id)).toEqual([11, 10])
    // Deduplicates alias rows with same id and keeps highest-ranked match
    expect(searchPlayers(index, "istanbul bb")).toEqual([
      { id: 30, name: "İstanbul BB", hint: "Başakşehir", duplicate: false },
    ])
    expect(searchPlayers(index, "apoel")).toEqual([
      { id: 40, name: "APOEL", hint: "", duplicate: false },
    ])
  })

  it("keeps ranking and deduplication when bucket fills with alias overlap and exclude filtering", () => {
    const rows: PlayerIndexRow[] = [
      [1, "Alia", ""], // rank 0 for "alia"
      [1, "Alia", "", "Alia One"], // rank 1 for "alia" (same id as rank 0)
      [2, "Alia B", ""], // rank 1 for "alia"
      [3, "Alia C", ""], // rank 1 for "alia"
      [4, "X Alia", ""], // rank 2 for "alia"
    ]
    const index = buildPlayerIndex(rows)

    expect(searchPlayers(index, "alia", 2).map((p) => p.id)).toEqual([1, 2])
    expect(searchPlayers(index, "alia", 3).map((p) => p.id)).toEqual([1, 2, 3])

    // Exclude-filtered pool (mirrors PlayerSearch.tsx) preserves order and ranking
    const excluded = new Set([1, 2])
    const pool = index.filter((p) => !excluded.has(p.id))
    expect(searchPlayers(pool, "alia", 2).map((p) => p.id)).toEqual([3, 4])
  })

  it("handles edge cases and unsorted direct-caller fixtures with Turkish collation", () => {
    const unsorted = [
      { id: 1, name: "Şenol", hint: "", duplicate: false, key: "SENOL", words: ["SENOL"] },
      { id: 2, name: "Serkan", hint: "", duplicate: false, key: "SERKAN", words: ["SERKAN"] },
      { id: 3, name: "Selim", hint: "", duplicate: false, key: "SELIM", words: ["SELIM"] },
      { id: 1, name: "Şenol", hint: "alias", duplicate: false, key: "SENOLALIAS", words: ["SENOL", "ALIAS"] },
    ]
    expect(searchPlayers(unsorted, "se").map((p) => p.id)).toEqual([3, 2, 1])
    expect(searchPlayers(unsorted, "se", 0)).toEqual([])
    expect(searchPlayers(unsorted, "se", -1)).toEqual([])
    expect(searchPlayers([], "se")).toEqual([])
    expect(searchPlayers(unsorted, "s")).toEqual([])
    expect(searchPlayers(unsorted, "   ")).toEqual([])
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

  it("blocks any second try after a miss, including on a matching square and after reload", () => {
    const first = kesisimGuess(grid, kesisimInitialState(), 0, { id: 101, name: "A" })
    expect(first.result).toBe("wrong")
    const correct = kesisimGuess(grid, first.state, 2, { id: 102, name: "B" })
    const restored = JSON.parse(JSON.stringify(correct.state))
    for (const cell of [0, 1, 3]) {
      const repeat = kesisimGuess(grid, restored, cell, { id: 101, name: "Alias" })
      expect(repeat.result).toBe("duplicate")
      expect(repeat.state).toBe(restored)
      expect(repeat.state.used).toBe(2)
    }
    expect(kesisimGuess(grid, restored, 1, { id: 200, name: "A" }).result).toBe("correct")
  })

  it("allows twelve guesses for nine squares, including after loading a nine-guess game", () => {
    let state = kesisimInitialState()
    for (let index = 0; index < 9; index += 1) state = kesisimGuess(grid, state, index, { id: 999 + index, name: "X" }).state
    expect(kesisimFinished({ cells: state.cells, used: 9 })).toBe(false)
    for (let index = 9; index < 12; index += 1) {
      expect(kesisimFinished(state)).toBe(false)
      state = kesisimGuess(grid, state, 0, { id: 999 + index, name: "X" }).state
    }
    expect(kesisimFinished(state)).toBe(true)
    expect(kesisimGuess(grid, state, 0, { id: 100, name: "A" }).result).toBe("over")
    expect(kesisimShareText(state, 3, "u").split("\n")[1]).toBe("0/9")
  })

  it.each([0, 3])("finishes as soon as all nine squares are filled after %i misses", (misses) => {
    let state = kesisimInitialState()
    for (let i = 0; i < misses; i++) state = kesisimGuess(grid, state, 0, { id: 300 + i, name: "X" }).state
    for (let i = 0; i < 9; i++) state = kesisimGuess(grid, state, i, { id: 100 + i, name: "A" }).state
    expect(kesisimFinished(state)).toBe(true)
    expect(state.used).toBe(9 + misses)
    expect(kesisimShareText(state, 1, "u")).toContain("9/9")
  })

  it("gives up with the filled squares as the score", () => {
    let state = kesisimGuess(grid, kesisimInitialState(), 4, { id: 104, name: "A" }).state
    state = kesisimGuess(grid, state, 0, { id: 999, name: "X" }).state
    expect(kesisimFinished({ cells: state.cells, used: state.used })).toBe(false)
    state = kesisimGiveUp(state)
    expect(kesisimFinished(state)).toBe(true)
    expect(kesisimFilled(state)).toBe(1)
    expect(kesisimGuess(grid, state, 0, { id: 100, name: "B" }).result).toBe("over")
    expect(kesisimShareText(state, 3, "u")).toBe("Kesişim #3\n1/9\n⬜⬜⬜\n⬜🟩⬜\n⬜⬜⬜\nu")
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

  it("gives up as a loss with every clue open", () => {
    let state = kariyerGuess(puzzle, kariyerInitialState(), { player: 1, name: "x" }).state
    expect(kariyerFinished(puzzle, { guesses: state.guesses })).toBe(false)
    state = kariyerGiveUp(state)
    expect(kariyerFinished(puzzle, state)).toBe(true)
    expect(kariyerRevealed(puzzle, state)).toBe(5)
    expect(kariyerGuess(puzzle, state, { player: 7, name: "P" }).result).toBe("over")
    expect(formatScore("kariyer", kariyerScore(puzzle, state))).toBe("X/6")
    expect(kariyerShareText(puzzle, state, 2, "u")).toBe("Kariyer #2\nX/6\n🟥\nu")
  })
})

describe("hangisi", () => {
  const puzzle: HangisiPuzzle = {
    rounds: [
      { metric: "m", a: { player: 1, name: "a", detail: "", value: 5 }, b: { player: 2, name: "b", detail: "", value: 9 } },
      { metric: "m", a: { player: 3, name: "c", detail: "", value: 7 }, b: { player: 4, name: "d", detail: "", value: 2 } },
    ],
  }

  it.each(["a", "b"] as const)("credits side %s if both career totals are equal", (side) => {
    const round = puzzle.rounds[0]
    const tied = { rounds: [{ ...round, b: { ...round.b, value: round.a.value } }] }
    const state = hangisiPick(tied, hangisiInitialState(), side)
    expect(hangisiScore(tied, state)).toBe(1)
    expect(hangisiShareText(tied, state, 1, "u")).toContain("1/1\n🟩")
  })

  it("scores picks and stops at the last round", () => {
    let state = hangisiInitialState()
    state = hangisiPick(puzzle, state, "b")
    state = hangisiPick(puzzle, state, "b")
    expect(hangisiFinished(puzzle, state)).toBe(true)
    expect(hangisiScore(puzzle, state)).toBe(1)
    expect(hangisiPick(puzzle, state, "a")).toBe(state)
  })
})

describe("hoca", () => {
  const puzzle: HocaPuzzle = {
    match: 1,
    team: { id: 36, name: "Fenerbahçe" },
    opponent: { id: 120, name: "Kocaelispor" },
    home: false,
    date: "2000-08-11",
    season: 2000,
    formation: "3-5-2",
    players: Array.from({ length: 11 }, (_, index) => ({ number: index + 1, country: "Türkiye", name: `Oyuncu ${index + 1}` })),
    coach: { id: 9, name: "Mustafa Denizli" },
  }

  it("opens a clue per wrong guess and scores guesses used", () => {
    let state = hocaInitialState()
    expect(hocaClues(puzzle, state)).toBe(0)
    let outcome = hocaGuess(puzzle, state, { id: 141, name: "Galatasaray" })
    expect(outcome.result).toBe("wrong")
    state = outcome.state
    expect(hocaClues(puzzle, state)).toBe(1)
    expect(hocaGuess(puzzle, state, { id: 141, name: "Galatasaray" }).result).toBe("duplicate")
    state = hocaGuess(puzzle, state, { id: 114, name: "Beşiktaş" }).state
    expect(hocaClues(puzzle, state)).toBe(2)
    outcome = hocaGuess(puzzle, state, { id: 36, name: "Fenerbahçe" })
    expect(outcome.result).toBe("correct")
    state = outcome.state
    expect(hocaFinished(puzzle, state)).toBe(true)
    expect(hocaClues(puzzle, state)).toBe(5)
    expect(hocaGuess(puzzle, state, { id: 1, name: "x" }).result).toBe("over")
    expect(hocaScore(puzzle, state)).toBe(4)
    expect(hocaShareText(puzzle, state, 4, "u")).toBe("Kadro #4\n3/6\n🟥🟥🟩\nu")
  })

  it("ends after six wrong guesses", () => {
    let state = hocaInitialState()
    for (const id of [1, 2, 3, 4, 5, 6]) state = hocaGuess(puzzle, state, { id, name: "x" }).state
    expect(hocaFinished(puzzle, state)).toBe(true)
    expect(hocaScore(puzzle, state)).toBe(0)
    expect(hocaShareText(puzzle, state, 1, "u").split("\n")[1]).toBe("X/6")
    expect(formatScore("hoca", 4)).toBe("3/6")
  })

  it("gives up as a loss with every clue open", () => {
    let state = hocaGuess(puzzle, hocaInitialState(), { id: 141, name: "Galatasaray" }).state
    expect(hocaFinished(puzzle, { guesses: state.guesses })).toBe(false)
    state = hocaGiveUp(state)
    expect(hocaFinished(puzzle, state)).toBe(true)
    expect(hocaClues(puzzle, state)).toBe(5)
    expect(hocaGuess(puzzle, state, { id: 36, name: "Fenerbahçe" }).result).toBe("over")
    expect(formatScore("hoca", hocaScore(puzzle, state))).toBe("X/6")
    expect(hocaShareText(puzzle, state, 1, "u")).toBe("Kadro #1\nX/6\n🟥\nu")
  })

  it("draws flags", () => {
    expect(flagCode("Türkiye")).toBe("tr")
    expect(flagCode("İngiltere")).toBe("gb-eng")
    expect(flagCode("Atlantis")).toBe("")
  })

  it("parses games.csv labels and seasons", () => {
    expect(parseMatchLabel("Kocaelispor vs. Fenerbahce - Friday August 11 - 2000")).toEqual({
      home: "Kocaelispor",
      away: "Fenerbahce",
      date: "2000-08-11",
    })
    expect(parseMatchLabel("A vs. B - Monday February 30 - 2026")?.date).toBeNull()
    expect(matchSeason("2020-07-26")).toBe(2019)
    expect(matchSeason("2020-09-12")).toBe(2020)
  })

  it("matches CSV surnames as whole words", () => {
    expect(surnameMatches("RECBER", "Rüştü Reçber")).toBe(true)
    expect(surnameMatches("AHMED HASSAN", "Ahmed Hassan")).toBe(true)
    expect(surnameMatches("AK", "Akın Vardar")).toBe(false)
  })

  it("picks the latest spell when coach spells overlap", () => {
    const rows = [
      { coach: 1, name: "A", club: 5, from: "2010-07-01", to: "2011-03-01", matches: 30 },
      { coach: 2, name: "B", club: 5, from: "2011-03-01", to: null, matches: 40 },
      { coach: 3, name: "C", club: 6, from: "2010-07-01", to: null, matches: 40 },
    ]
    expect(coachesAt(rows, 5, "2011-03-01", "2026-12-08").map((row) => row.coach)).toEqual([2, 1])
    expect(coachesAt(rows, 5, "2012-01-01", "2026-12-08").map((row) => row.coach)).toEqual([2])
    expect(coachesAt(rows, 5, "2009-01-01", "2026-12-08")).toEqual([])
  })
})

describe("kim give up", () => {
  const puzzle = { player: 1 } as KimPuzzle

  it("gives up as a loss", () => {
    let state = kimGuess(puzzle, kimInitialState(), { player: 2, name: "B" }).state
    expect(kimFinished(puzzle, { guesses: state.guesses })).toBe(false)
    state = kimGiveUp(state)
    expect(kimFinished(puzzle, state)).toBe(true)
    expect(kimGuess(puzzle, state, { player: 1, name: "Gizli" }).result).toBe("over")
    expect(formatScore("kim", kimScore(puzzle, state))).toBe("X/8")
  })
})

describe("playerIndex", () => {
  const stint = (player: number, season: number, club = 141): Stint => ({
    player,
    season,
    club,
    apps: 10,
    goals: 1,
    assists: 0,
    minutes: 900,
    number: null,
    yellow: 0,
    secondYellow: 0,
    red: 0,
    subsOn: 0,
    subsOff: 0,
    age: null,
  })

  const data: Dataset = {
    players: new Map([
      [1, { name: "Hakan Şükür", nat: ["Türkiye"], pos: "Centre-Forward" }],
      [20, { name: "Ahmet Yılmaz", nat: ["Türkiye"], pos: "Midfield" }],
      [10, { name: "Ahmet Yılmaz", nat: ["Türkiye"], pos: "Defender" }],
      [3, { name: "Çetin Kaya", nat: ["Türkiye"], pos: "Goalkeeper" }],
    ]),
    clubs: new Map([[141, { name: "Galatasaray" }]]),
    stints: [],
    byPlayer: new Map([
      [1, [stint(1, 2000), stint(1, 2007)]],
      [20, [stint(20, 2018)]],
      [10, [stint(10, 2005), stint(10, 2009)]],
      [3, [stint(3, 2012)]],
    ]),
    seasons: [2000, 2005, 2007, 2009, 2012, 2018],
  }

  it("emits empty hints for unique names and year spans without club names for duplicates", () => {
    const rows = playerIndex(data)
    expect(rows).toEqual([
      [10, "Ahmet Yılmaz", "2005-2010"],
      [20, "Ahmet Yılmaz", "2018/19"],
      [3, "Çetin Kaya", ""],
      [1, "Hakan Şükür", ""],
    ])
    for (const [, , hint] of rows) expect(hint).not.toContain(" · ")
  })

  it("filters by ids before counting duplicate names", () => {
    expect(playerIndex(data, new Set([1, 10]))).toEqual([
      [10, "Ahmet Yılmaz", ""],
      [1, "Hakan Şükür", ""],
    ])
  })

  it("distinguishes namesakes with the same seasons without giving away a club", () => {
    const byPlayer = new Map(data.byPlayer)
    byPlayer.set(10, [stint(10, 2018)])
    const index = buildPlayerIndex(playerIndex({ ...data, byPlayer }))
    expect(searchPlayers(index, "ahmet yilmaz").map((player) => player.hint)).toEqual([
      "2018/19 (Defans)",
      "2018/19 (Orta saha)",
    ])
  })
})
