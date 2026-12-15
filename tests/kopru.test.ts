import { describe, expect, it } from "vitest"
import {
  type KopruSquads,
  kopruBench,
  kopruChains,
  kopruFinished,
  kopruFromBench,
  kopruGiveUp,
  kopruMisses,
  kopruGuess,
  kopruRoutes,
  kopruInitialState,
  kopruLink,
  kopruLinkLabel,
  kopruScore,
  kopruShareText,
  kopruSolved,
  kopruTeams,
  kopruToBench,
} from "@/lib/games/kopru"
import { formatScore } from "@/lib/games/meta"
import type { KopruPuzzle } from "@/lib/games/types"
import { loadDataset, playerIndex, withCup } from "@/pipeline/games/dataset"
import { kopruCheck, kopruContext, kopruFresh, kopruGraph, kopruRoutesFrom, kopruRoutesOk, kopruSquads } from "@/pipeline/games/kopru"
import { addDays, readSchedule } from "@/pipeline/games/schedule-file"

describe("kopru routes", () => {
  it("lists every shortest route", () => {
    const teams = kopruTeams({
      clubs: { 1: "Kulüp A" },
      squads: [
        [1, 2010, 10, 11, 12],
        [1, 2011, 11, 20, 13],
        [1, 2012, 12, 20],
        [1, 2013, 14, 20],
      ],
    })
    expect(kopruRoutes(teams, 10, 20).sort()).toEqual([[11], [12]])
    expect(kopruRoutes(teams, 10, 14).sort()).toEqual([
      [11, 20],
      [12, 20],
    ])
    expect(kopruRoutes(teams, 10, 99)).toEqual([])
  })
})

describe("kopru", () => {
  const squads: KopruSquads = {
    clubs: { 1: "Kulüp A", 2: "Kulüp B" },
    squads: [
      [1, 2010, 10, 11],
      [1, 2011, 11, 12],
      [2, 2012, 12, 13],
    ],
  }
  const teams = kopruTeams(squads)
  const puzzle: KopruPuzzle = {
    a: { id: 10, name: "A" },
    b: { id: 13, name: "B" },
    route: [
      { id: 11, name: "X" },
      { id: 12, name: "Y" },
    ],
  }

  it("links teammates by their first shared club-season", () => {
    expect(kopruLink(teams, 10, 11)).toEqual({ club: "Kulüp A", season: 2010 })
    expect(kopruLinkLabel(kopruLink(teams, 12, 13)!)).toBe("Kulüp B 2012/13")
    expect(kopruLink(teams, 10, 13)).toBeNull()
  })

  it("adds guesses to the chain for free and benches the rest for a try", () => {
    let state = kopruInitialState()
    let outcome = kopruGuess(puzzle, state, teams, { player: 99, name: "Z" })
    expect(outcome.result).toBe("bench")
    state = outcome.state
    expect(kopruMisses(puzzle, state, teams)).toBe(1)
    expect(kopruGuess(puzzle, state, teams, { player: 99, name: "Z" }).result).toBe("duplicate")
    expect(kopruGuess(puzzle, state, teams, { player: 13, name: "B" }).result).toBe("duplicate")
    outcome = kopruGuess(puzzle, state, teams, { player: 12, name: "Y" })
    expect(outcome.result).toBe("bottom")
    state = outcome.state
    expect(kopruSolved(puzzle, state, teams)).toBe(false)
    outcome = kopruGuess(puzzle, state, teams, { player: 11, name: "X" })
    expect(outcome.result).toBe("top")
    state = outcome.state
    expect(kopruChains(puzzle, state, teams)).toEqual({ top: [11], bottom: [12] })
    expect(kopruSolved(puzzle, state, teams)).toBe(true)
    expect(kopruMisses(puzzle, state, teams)).toBe(1)
    expect(kopruGuess(puzzle, state, teams, { player: 1, name: "x" }).result).toBe("over")
    expect(kopruScore(puzzle, state, teams)).toBe(5)
    expect(kopruShareText(puzzle, state, teams, 5, "u")).toBe("Köprü #5\n1 yanlış · en kısa 2\n🟥🟩🟩\nu")
  })

  it("joins a guess to a middle player and benches the players after him", () => {
    const wide = kopruTeams({ ...squads, squads: [...squads.squads, [3, 2014, 11, 60]] })
    const far: KopruPuzzle = { ...puzzle, b: { id: 70, name: "F" } }
    let state = kopruGuess(far, kopruInitialState(), wide, { player: 11, name: "X" }).state
    state = kopruGuess(far, state, wide, { player: 12, name: "Y" }).state
    expect(kopruChains(far, state, wide)).toEqual({ top: [11, 12], bottom: [] })
    state = kopruGuess(far, state, wide, { player: 60, name: "M" }).state
    expect(kopruChains(far, state, wide)).toEqual({ top: [11, 60], bottom: [] })
    expect(kopruBench(far, state, wide).map((entry) => entry.player)).toEqual([12])
    expect(kopruMisses(far, state, wide)).toBe(0)
  })

  it("moves players between the bench and the chain for free", () => {
    const wide = kopruTeams({ ...squads, squads: [...squads.squads, [2, 2013, 12, 50]] })
    let state = kopruGuess(puzzle, kopruInitialState(), wide, { player: 50, name: "W" }).state
    expect(kopruBench(puzzle, state, wide).map((entry) => entry.player)).toEqual([50])
    expect(kopruFromBench(puzzle, state, wide, 50)).toBeNull()
    state = kopruGuess(puzzle, state, wide, { player: 12, name: "Y" }).state
    state = kopruFromBench(puzzle, state, wide, 50)!
    expect(kopruChains(puzzle, state, wide)).toEqual({ top: [], bottom: [50, 12] })
    expect(kopruBench(puzzle, state, wide)).toEqual([])
    expect(kopruMisses(puzzle, state, wide)).toBe(1)
    state = kopruToBench(puzzle, state, wide, 12)
    expect(kopruChains(puzzle, state, wide)).toEqual({ top: [], bottom: [50, 12] })
    state = kopruToBench(puzzle, state, wide, 50)
    expect(kopruChains(puzzle, state, wide)).toEqual({ top: [], bottom: [12] })
  })

  it("rebuilds the chain for saves that only have guesses", () => {
    const state = { guesses: [{ player: 11, name: "X" }, { player: 12, name: "Y" }] }
    expect(kopruChains(puzzle, state, teams)).toEqual({ top: [11, 12], bottom: [] })
    expect(kopruSolved(puzzle, state, teams)).toBe(true)
    expect(kopruScore(puzzle, state, teams)).toBe(6)
  })

  it("fails after six misses when nothing on the bench fits", () => {
    let state = kopruInitialState()
    state = kopruGuess(puzzle, state, teams, { player: 11, name: "X" }).state
    for (let id = 1; id <= 6; id += 1) state = kopruGuess(puzzle, state, teams, { player: id, name: "x" }).state
    expect(kopruMisses(puzzle, state, teams)).toBe(6)
    expect(kopruFinished(puzzle, state, teams)).toBe(true)
    expect(kopruScore(puzzle, state, teams)).toBe(0)
    expect(kopruShareText(puzzle, state, teams, 1, "u").split("\n")[1]).toBe("X · en kısa 2")
    expect(formatScore("kopru", 4)).toBe("4/6")
  })

  it("gives up as a loss", () => {
    let state = kopruGuess(puzzle, kopruInitialState(), teams, { player: 11, name: "X" }).state
    expect(kopruFinished(puzzle, state, teams)).toBe(false)
    state = kopruGiveUp(state)
    expect(kopruFinished(puzzle, state, teams)).toBe(true)
    expect(kopruGuess(puzzle, state, teams, { player: 12, name: "Y" }).result).toBe("over")
    expect(kopruScore(puzzle, state, teams)).toBe(0)
    expect(kopruShareText(puzzle, state, teams, 1, "u")).toBe("Köprü #1\nX · en kısa 2\n🟩\nu")
  })
})

describe("kopru schedule", () => {
  const data = loadDataset()
  const everyone = loadDataset(0)
  const rosters = withCup(everyone)
  const context = kopruContext(data, rosters)
  const squads = kopruSquads(rosters)
  const graph = kopruGraph(squads)
  // The original schedule was selected with the old ten-game cutoff. Keep every
  // route playable even if a one-game or Cup link makes a shorter route possible.
  const originalGraph = kopruGraph(kopruSquads({
    ...data, stints: data.stints.filter(({ season, apps }) => season <= 2025 && apps >= 10),
  }))
  const schedule = readSchedule<KopruPuzzle>("kopru")!
  const days = Object.entries(schedule.days).sort(([a], [b]) => a.localeCompare(b))

  it("runs every day from 2026-12-08 to at least 2027-12-31", () => {
    expect(schedule.start).toBe("2026-12-08")
    days.forEach(([key], index) => expect(key).toBe(addDays(schedule.start, index)))
    expect(days.at(-1)![0] >= "2027-12-31").toBe(true)
  })

  it("includes every appearance once, including one-match players and searchable Cup-only players", () => {
    const teams = kopruTeams(squads)
    expect(kopruLink(teams, 114619, 84880)).toEqual({ club: "Trabzonspor", season: 1985 })
    const actual = squads.squads.flatMap(([club, season, ...players]) => players.map((id) => [club, season, id].join(":")))
    const expected = rosters.stints
      .filter(({ season, apps }) => season <= 2026 && apps >= 1)
      .map(({ club, season, player }) => [club, season, player].join(":"))
    expect(actual.sort()).toEqual(expected.sort())
    expect(new Set(actual).size).toBe(actual.length)
    const index = new Map(playerIndex(rosters).map(([id, name]) => [id, name]))
    expect(index.size).toBeGreaterThan(everyone.byPlayer.size)
    for (const id of teams.byPlayer.keys()) expect(index.get(id)).toBe(rosters.players.get(id)?.name)
  })

  it("publishes a shortest example in the same graph as the player sees", () => {
    for (const [day, entry] of days) {
      const fresh = kopruFresh(rosters, graph, entry)
      expect(kopruCheck(graph, fresh), day).toBeNull()
      expect([fresh.a, fresh.b]).toEqual([entry.a, entry.b])
    }
    expect(kopruFresh(rosters, graph, schedule.days["2027-03-04"]).route).toHaveLength(1)
  })

  it("covers full league history without filtering out one-game players", () => {
    for (const [, season, ...players] of squads.squads) {
      expect(season).toBeGreaterThanOrEqual(1985)
      expect(season).toBeLessThanOrEqual(2026)
      expect(players.length).toBeGreaterThan(0)
    }
  })

  it("leads with a familiar example when new links shorten a bridge", () => {
    const apps = (id: number) => rosters.byPlayer.get(id)!.reduce((sum, stint) => sum + stint.apps, 0)
    for (const [day, entry] of days) {
      const fresh = kopruFresh(rosters, graph, entry)
      if (fresh.route.length >= entry.route.length) continue
      const common = [...graph.get(entry.a.id)!].filter((id) => graph.get(entry.b.id)!.has(id))
      expect(apps(fresh.route[0].id), day).toBe(Math.max(...common.map(apps)))
    }
  })

  it("joins famous players who never played together and preserves the original routes", () => {
    // Any apps in any season; a season without a match between two at the same club counts too.
    const seasons = new Map<number, Set<string>>()
    for (const stint of rosters.stints) {
      const played = rosters.byPlayer.get(stint.player)!
      const keys = (seasons.get(stint.player) ?? new Set<string>()).add(`${stint.club}:${stint.season}`)
      const gap = !played.some((other) => other.season === stint.season + 1)
      if (gap && played.some((other) => other.club === stint.club && other.season === stint.season + 2)) {
        keys.add(`${stint.club}:${stint.season + 1}`)
      }
      seasons.set(stint.player, keys)
    }
    const pool = new Set(context.pool)
    for (const [dateKey, puzzle] of days) {
      const chain = [puzzle.a, ...puzzle.route, puzzle.b]
      for (let i = 1; i < chain.length; i++) expect(graph.get(chain[i - 1].id)?.has(chain[i].id), dateKey).toBe(true)
      expect([1, 2]).toContain(puzzle.route.length)
      expect(pool.has(puzzle.a.id) && pool.has(puzzle.b.id), dateKey).toBe(true)
      expect([...seasons.get(puzzle.a.id)!].some((key) => seasons.get(puzzle.b.id)!.has(key)), dateKey).toBe(false)
      for (const player of chain) expect(player.name).toBe(rosters.players.get(player.id)?.name)
      const current = kopruRoutesFrom(graph, puzzle.a.id)(puzzle.b.id)!
      // Only the original calendar was chosen with the previous eligibility rules.
      if (dateKey > "2027-12-31") {
        expect(kopruRoutesOk(context, current), dateKey).toBe(true)
        continue
      }
      const original = kopruRoutesFrom(originalGraph, puzzle.a.id)(puzzle.b.id)!
      expect(kopruRoutesOk(context, original), dateKey).toBe(true)
      if (original[0].length === current[0].length) {
        expect(current.map((route) => route.join("-")), dateKey).toEqual(expect.arrayContaining(original.map((route) => route.join("-"))))
      } else {
        expect(current[0].length, dateKey).toBeLessThan(original[0].length)
      }
    }
  })

  it("never repeats an endpoint within 60 days", () => {
    const last = new Map<number, string>()
    for (const [dateKey, puzzle] of days) {
      for (const player of [puzzle.a.id, puzzle.b.id]) {
        const previous = last.get(player)
        if (previous) expect(previous < addDays(dateKey, -60), `${player} ${dateKey}`).toBe(true)
        last.set(player, dateKey)
      }
    }
  })

  it("mixes one and two players between", () => {
    const short = days.filter(([, puzzle]) => puzzle.route.length === 1).length / days.length
    expect(short).toBeGreaterThan(0.3)
    expect(short).toBeLessThan(0.7)
  })
})
