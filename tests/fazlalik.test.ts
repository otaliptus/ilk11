import { describe, expect, it } from "vitest"
import {
  fazlalikFinished,
  fazlalikInitialState,
  fazlalikPick,
  fazlalikPuzzleId,
  fazlalikScore,
  fazlalikSeasons,
  fazlalikShareText,
} from "@/lib/games/fazlalik"
import { formatScore } from "@/lib/games/meta"
import type { FazlalikPuzzle, FazlalikRound } from "@/lib/games/types"
import { loadDataset, withCup } from "@/pipeline/games/dataset"
import { FAZLALIK_BIG, fazlalikCheck, fazlalikContext, fazlalikFresh, fazlalikThrees } from "@/pipeline/games/fazlalik"
import { addDays, readSchedule } from "@/pipeline/games/schedule-file"

function round(odd: number): FazlalikRound {
  return {
    players: [1, 2, 3, 4].map((id) => ({ id: odd * 10 + id, name: `P${id}` })),
    odd: odd * 10 + 4,
    club: { id: 1, name: "Kulüp" },
    seasons: [2010],
    season: 2010,
    oddClub: { id: 2, name: "Öteki" },
  }
}

describe("fazlalik", () => {
  const puzzle: FazlalikPuzzle = { rounds: [1, 2, 3, 4, 5].map(round) }

  it("scores picks of the odd one and shares the squares", () => {
    let state = fazlalikInitialState()
    state = fazlalikPick(puzzle, state, 99)
    expect(state.picks).toEqual([])
    for (const pick of [14, 21, 34, 44, 52]) state = fazlalikPick(puzzle, state, pick)
    expect(fazlalikFinished(puzzle, state)).toBe(true)
    expect(fazlalikPick(puzzle, state, 54)).toBe(state)
    expect(fazlalikScore(puzzle, state)).toBe(3)
    expect(fazlalikShareText(puzzle, state, 7, "u")).toBe("Fazlalık #7\n3/5\n🟩🟥🟩🟩🟥\nu")
    expect(formatScore("fazlalik", 3)).toBe("3/5")
  })

  it("labels seasons as ranges and ids puzzles by their rounds", () => {
    expect(fazlalikSeasons([2016, 2014, 2015, 2019])).toBe("2014/15–2016/17, 2019/20")
    expect(fazlalikSeasons([2009])).toBe("2009/10")
    expect(fazlalikPuzzleId(puzzle)).toBe(fazlalikPuzzleId({ rounds: [1, 2, 3, 4, 5].map(round) }))
    expect(fazlalikPuzzleId(puzzle)).not.toBe(fazlalikPuzzleId({ rounds: [1, 2, 3, 4, 6].map(round) }))
  })
})

describe("fazlalik schedule", () => {
  const data = loadDataset()
  const everyone = loadDataset(0)
  const rosters = withCup(everyone)
  const context = fazlalikContext(data, everyone, rosters)
  const schedule = readSchedule<FazlalikPuzzle>("fazlalik")!
  const days = Object.entries(schedule.days).sort(([a], [b]) => a.localeCompare(b))
  const apps = (player: number, club: number, season: number) =>
    rosters.byPlayer.get(player)?.find((stint) => stint.club === club && stint.season === season)?.apps ?? 0

  it("includes a teammate whose only game that season was in the Cup", () => {
    // Kerem Şeras at Kasımpaşa in 2015/16.
    expect(everyone.byPlayer.get(33797)?.some((s) => s.club === 10484 && s.season === 2015)).toBe(false)
    expect(context.eligible.get(2015)).toContainEqual({ player: 33797, club: 10484, season: 2015, apps: 1, cupOnly: true })
  })

  it("runs every day from 2026-12-08 to at least 2027-12-31", () => {
    expect(schedule.start).toBe("2026-12-08")
    days.forEach(([key], index) => expect(key).toBe(addDays(schedule.start, index)))
    expect(days.at(-1)![0] >= "2027-12-31").toBe(true)
  })

  it("passes the build check", () => {
    for (const [dateKey, puzzle] of days) expect(fazlalikCheck(context, fazlalikFresh(context, puzzle)), dateKey).toEqual([])
  })

  it("uses players with 100+ apps or 80+ for one big club, including the current season since 2000/01", () => {
    for (const [dateKey, puzzle] of days) {
      for (const player of puzzle.rounds.flatMap((entry) => entry.players)) {
        const stints = data.byPlayer.get(player.id)!.filter((stint) => stint.season <= 2026)
        const total = stints.reduce((sum, stint) => sum + stint.apps, 0)
        const big = Math.max(
          ...FAZLALIK_BIG.map((club) => stints.filter((stint) => stint.club === club).reduce((sum, stint) => sum + stint.apps, 0))
        )
        expect(total >= 100 || big >= 80, `${dateKey} ${player.name}`).toBe(true)
      }
    }
  })

  it("accepts one league or Cup game and excludes anyone who played for the club from being the odd one", () => {
    const clubSeasons = new Map<number, Set<string>>()
    for (const stint of rosters.stints) {
      clubSeasons.set(stint.player, (clubSeasons.get(stint.player) ?? new Set<string>()).add(`${stint.club}:${stint.season}`))
    }
    for (const [dateKey, puzzle] of days) {
      for (const entry of puzzle.rounds) {
        const trio = entry.players.map((player) => player.id).filter((id) => id !== entry.odd)
        expect(trio, dateKey).toHaveLength(3)
        for (const player of trio) expect(apps(player, entry.club.id, entry.season), dateKey).toBeGreaterThanOrEqual(1)
        expect(apps(entry.odd, entry.oddClub.id, entry.season), dateKey).toBeGreaterThanOrEqual(1)
        expect(rosters.byPlayer.get(entry.odd)!.some((stint) => stint.club === entry.club.id), dateKey).toBe(false)
        // No other three of the four ever shared a club-season.
        for (const player of trio) {
          const [a, b, c] = entry.players.map((other) => other.id).filter((id) => id !== player)
          const shared = [...clubSeasons.get(a)!].some((key) => clubSeasons.get(b)!.has(key) && clubSeasons.get(c)!.has(key))
          expect(shared, dateKey).toBe(false)
        }
      }
    }
  })

  it("spreads a day over five eras and clubs, with 2+ big clubs and no player twice", () => {
    for (const [dateKey, puzzle] of days) {
      const eras = puzzle.rounds.map((entry) => Math.min(2020, entry.season - (entry.season % 5)))
      expect(new Set(eras).size, dateKey).toBe(5)
      expect(new Set(puzzle.rounds.map((entry) => entry.club.id)).size, dateKey).toBe(5)
      expect(puzzle.rounds.filter((entry) => FAZLALIK_BIG.includes(entry.club.id)).length, dateKey).toBeGreaterThanOrEqual(2)
      const players = puzzle.rounds.flatMap((entry) => entry.players.map((player) => player.id))
      expect(new Set(players).size, dateKey).toBe(20)
    }
  })

  it("never repeats three of a round's four players", () => {
    const seen = new Map<string, string>()
    for (const [dateKey, puzzle] of days) {
      for (const entry of puzzle.rounds) {
        for (const three of fazlalikThrees(entry)) {
          expect(seen.get(three), `${dateKey} ${three}`).toBeUndefined()
          seen.set(three, dateKey)
        }
      }
    }
  })

  it("picks odd ones who are no big-club icon, mostly teammates of one of the three elsewhere, rarely at a rival big club", () => {
    const rounds = days.flatMap(([, puzzle]) => puzzle.rounds)
    for (const entry of rounds) {
      const stints = everyone.byPlayer.get(entry.odd)!
      const total = stints.reduce((sum, stint) => sum + stint.apps, 0)
      for (const club of FAZLALIK_BIG) {
        const apps = stints.filter((stint) => stint.club === club).reduce((sum, stint) => sum + stint.apps, 0)
        expect(apps >= 120 && apps * 2 > total, `${entry.odd} at ${club}`).toBe(false)
      }
    }
    const seasons = (player: number) => new Set(rosters.byPlayer.get(player)!.map((stint) => `${stint.club}:${stint.season}`))
    const herrings = rounds.filter((entry) => {
      const odd = seasons(entry.odd)
      return entry.players.some((player) => player.id !== entry.odd && [...seasons(player.id)].some((key) => odd.has(key)))
    })
    expect(herrings.length / rounds.length).toBeGreaterThan(0.9)
    const rivals = rounds.filter((entry) => FAZLALIK_BIG.includes(entry.oddClub.id))
    expect(rivals.length / rounds.length).toBeLessThanOrEqual(0.25)
  })
})
