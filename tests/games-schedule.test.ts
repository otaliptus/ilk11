import { describe, expect, it } from "vitest"
import fixtures from "@/data/superlig/fixtures.json"
import snapshot from "@/data/superlig/snapshot.json"
import tables from "@/data/superlig/tables.json"
import { buildPlayerIndex, searchPlayers } from "@/lib/games/client"
import { duelloShared, type DuelloData } from "@/lib/games/duello"
import { flagCode } from "@/lib/games/flags"
import type { HangisiPuzzle, HocaEntry, KariyerPuzzle } from "@/lib/games/types"
import { loadDataset, playerIndex, totals, withCup } from "@/pipeline/games/dataset"
import { KESISIM_MIN_ANSWERS, type KesisimEntry, clubMembers, hangisiFresh, kariyerFresh, kesisimAnswers } from "@/pipeline/games/generate"
import { coachIndex, createHocaResolver, matchSeason, readCoaches, readLineups, teamIndex } from "@/pipeline/games/hoca"
import { addDays, readSchedule } from "@/pipeline/games/schedule-file"

const data = loadDataset()
const everyone = loadDataset(0)

function continuous(days: Record<string, unknown>, start: string) {
  const keys = Object.keys(days).sort()
  expect(keys[0]).toBe(start)
  keys.forEach((key, index) => expect(key).toBe(addDays(start, index)))
}

describe("current Süper Lig snapshot", () => {
  it("matches completed fixtures, standings and all eleven starters for every club", () => {
    const current = tables.at(-1)!
    const matches = fixtures.filter((game) => game.season === snapshot.season)
    expect(current.season).toBe(snapshot.season)
    expect(matches.map((game) => game.date).sort().at(-1)).toBe(snapshot.through)
    expect(new Set(matches.map((game) => game.match)).size).toBe(matches.length)
    expect(matches.length).toBeGreaterThanOrEqual(135)
    for (const row of current.rows) {
      const club = Number(row.club)
      const games = matches.filter((game) => game.home === club || game.away === club)
      expect(games).toHaveLength(row.p)
      expect(games.reduce((sum, game) => sum + (game.home === club ? game.hg : game.ag), 0)).toBe(row.gf)
      const appearances = data.stints.filter((s) => s.season === current.season && s.club === club)
      expect(appearances.reduce((sum, s) => sum + s.apps - s.subsOn, 0)).toBe(11 * row.p)
    }
  })
})

const rosters = withCup(everyone)
describe("historical Süper Lig and Turkish Cup rosters", () => {
  const members = clubMembers(rosters)
  const duello: DuelloData = { clubs: {} }
  for (const [club, players] of members) duello.clubs[club] = [...players]

  it("makes every player and club searchable, including careers completed before 2000", () => {
    const index = buildPlayerIndex(playerIndex(rosters), { presorted: true })
    expect(new Set(index.map(({ id }) => id))).toEqual(new Set(rosters.stints.map(({ player }) => player)))
    expect(new Set(teamIndex(everyone).map(([id]) => id))).toEqual(new Set(members.keys()))
    const senol = { id: 114619, name: "Şenol Güneş" }
    for (const query of ["senol", "Şenol Güneş", "senol gunes", "gunes senol"]) {
      expect(searchPlayers(index, query, Infinity)).toContainEqual(expect.objectContaining(senol))
    }
    const namesakes = searchPlayers(index, "ali turan")
    // Cup matches extend the older Ali Turan's career to 2001/02 and the younger one's back to 2002/03.
    const leagueNamesakes = playerIndex(everyone).filter(([, name]) => name === "Ali Turan")
    expect(leagueNamesakes).toContainEqual([723884, "Ali Turan", "1998/99"])
    expect(leagueNamesakes).toContainEqual([18547, "Ali Turan", "2004-2020"])
    expect(namesakes).toContainEqual(expect.objectContaining({ id: 723884, hint: "1998-2002", duplicate: true }))
    expect(namesakes).toContainEqual(expect.objectContaining({ id: 18547, hint: "2002-2020", duplicate: true }))
    expect(clubMembers(everyone).get(3207)?.get(573875)).toBe(194) // Salih Yorulmaz at Boluspor
  })

  it("uses the same played-a-match rule for Kesişim and Düello, including the two sides of 2000", () => {
    const pairs = [[36, 141, 90976], [449, 36, 214911], [114, 924, 6904], [449, 141, 6904], [1507, 36, 92224]]
    for (const [a, b, player] of pairs) {
      const [answers] = kesisimAnswers(members, { rows: [a], cols: [b] })
      expect(answers).toContain(player)
      expect(duelloShared(duello, a, b).sort((x, y) => x - y)).toEqual(answers)
    }
    expect(duelloShared(duello, 114, 1291)).not.toContain(6904) // Sergen's Siirt Jetpa contract
    expect(clubMembers(everyone).get(449)?.get(114619)).toBe(59)
    const unused = { ...everyone.stints[0], club: 1291, player: 6904, apps: 0 }
    expect(clubMembers({ ...everyone, stints: [unused] }).size).toBe(0)
  })
})

describe("kesisim schedule", () => {
  const schedule = readSchedule<KesisimEntry>("kesisim")!
  const members = clubMembers(rosters)

  it("is continuous with six distinct clubs and enough answers per cell", () => {
    continuous(schedule.days, schedule.start)
    for (const entry of Object.values(schedule.days)) {
      expect(new Set([...entry.rows, ...entry.cols]).size).toBe(6)
      for (const cell of kesisimAnswers(members, entry)) expect(cell.length).toBeGreaterThanOrEqual(KESISIM_MIN_ANSWERS)
    }
  })
})

describe("kariyer schedule", () => {
  const schedule = readSchedule<KariyerPuzzle>("kariyer")!

  it("includes the full recorded career and preserves researched gap labels", () => {
    for (const [day, entry] of Object.entries(schedule.days)) {
      const fresh = kariyerFresh(everyone, entry)
      const stints = everyone.byPlayer.get(entry.player)!
      expect(fresh.rows[0].from, day).toBe(Math.min(...stints.map(({ season }) => season)))
      const { apps, goals } = totals(stints)
      expect(fresh.rows.reduce((sum, row) => sum + row.apps, 0), day).toBe(apps)
      expect(fresh.rows.reduce((sum, row) => sum + row.goals, 0), day).toBe(goals)
      for (const gap of entry.gaps ?? []) expect(fresh.gaps, day).toContainEqual(gap)
    }
    const ragip = kariyerFresh(everyone, schedule.days["2027-01-23"])
    expect(ragip.rows[0]).toMatchObject({ club: "Trabzonspor", from: 1997, apps: 2 })
    expect(ragip.gaps).toContainEqual({ from: 1998, to: 2004, reason: "Süper Lig maçı yok" })
  })

  it("is continuous with known, unique players", () => {
    continuous(schedule.days, schedule.start)
    const players = Object.values(schedule.days).map((entry) => entry.player)
    expect(new Set(players).size).toBe(players.length)
    for (const entry of Object.values(schedule.days)) {
      expect(data.players.has(entry.player)).toBe(true)
      expect(entry.rows.length).toBeGreaterThanOrEqual(2)
      expect(entry.name.length).toBeGreaterThan(0)
    }
  })
})

describe("hangisi schedule", () => {
  const schedule = readSchedule<HangisiPuzzle>("hangisi")!

  it("uses complete careers for totals and keeps individual seasons intact", () => {
    for (const [day, entry] of Object.entries(schedule.days)) {
      const fresh = hangisiFresh(everyone, entry)
      fresh.rounds.forEach((round, index) => {
        expect(round.a.value, day).not.toBe(round.b.value)
        if (!round.metric.includes("toplam")) {
          expect(round).toEqual(entry.rounds[index])
          return
        }
        const stat = round.metric.endsWith("gol") ? "goals" : "apps"
        for (const side of [round.a, round.b]) {
          const total = everyone.byPlayer.get(side.player)!.reduce((sum, stint) => sum + stint[stat], 0)
          expect(side.value, day).toBe(total)
        }
      })
    }
    const round = hangisiFresh(everyone, schedule.days["2027-09-18"]).rounds[0]
    expect(round.a).toMatchObject({ name: "Hakan Şükür", value: 249 })
    expect(round.a.value).toBeGreaterThan(round.b.value)
  })

  it("is continuous with ten untied rounds and no repeated player in a day", () => {
    continuous(schedule.days, schedule.start)
    for (const entry of Object.values(schedule.days)) {
      expect(entry.rounds).toHaveLength(10)
      const ids = entry.rounds.flatMap((round) => [round.a.player, round.b.player])
      expect(new Set(ids).size).toBe(ids.length)
      for (const round of entry.rounds) expect(round.a.value).not.toBe(round.b.value)
    }
  })
})

describe("hoca schedule", () => {
  const schedule = readSchedule<HocaEntry>("hoca")!
  const entries = Object.values(schedule.days)
  const coaches = new Set(coachIndex(data, readCoaches(), "2026-12-08").map(([id]) => id))
  const teams = new Set(teamIndex(data).map(([id]) => id))

  it("runs every day from 2026-12-08 to at least 2027-12-31", () => {
    expect(schedule.start).toBe("2026-12-08")
    continuous(schedule.days, schedule.start)
    expect(Object.keys(schedule.days).sort().at(-1)! >= "2027-12-31").toBe(true)
  })

  it("never repeats a match", () => {
    const matches = entries.map((entry) => entry.match)
    expect(new Set(matches).size).toBe(matches.length)
  })

  it("resolves all starters in the original shirt order without changing the clues", () => {
    const resolve = createHocaResolver(data, readLineups())
    for (const entry of entries) {
      const { players } = resolve(entry)
      expect(players.map(({ number, country }) => ({ number, country }))).toEqual(entry.players)
      expect(players.every((player) => player.name.trim())).toBe(true)
    }
    const { players } = resolve(schedule.days["2026-12-14"])
    expect(players[0]).toMatchObject({ number: 21, name: "Muammer Yıldırım" })
    expect(players[10]).toMatchObject({ number: 58, name: "Ricardo Pedriel" })
    const changed = structuredClone(schedule.days["2026-12-14"])
    changed.players[0].number = 99
    expect(() => resolve(changed)).toThrow("player mismatch")
  })

  it("has eleven numbered, flagged players, known teams and a known coach", () => {
    for (const entry of entries) {
      const rows = entry.formation.split("-").map(Number)
      expect(rows.reduce((sum, count) => sum + count, 1)).toBe(11)
      expect(entry.players).toHaveLength(11)
      for (const player of entry.players) {
        expect(player.number).toBeGreaterThan(0)
        expect(flagCode(player.country)).not.toBe("")
      }
      expect(teams.has(entry.team.id) && teams.has(entry.opponent.id)).toBe(true)
      expect(entry.team.id).not.toBe(entry.opponent.id)
      expect(coaches.has(entry.coach.id)).toBe(true)
      expect(entry.season).toBe(matchSeason(entry.date))
      expect(entry.season).toBeGreaterThanOrEqual(2000)
    }
  })

  it("gives about half of the days to the big clubs", () => {
    const big = entries.filter((entry) => [141, 36, 114, 449].includes(entry.team.id)).length / entries.length
    expect(big).toBeGreaterThan(0.4)
    expect(big).toBeLessThan(0.6)
  })
})
