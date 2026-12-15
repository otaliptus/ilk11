import { describe, expect, it } from "vitest"
import {
  hedefBar,
  hedefOver,
  hedefFinished,
  hedefInitialState,
  hedefPick,
  hedefScore,
  hedefShareText,
  hedefStop,
  hedefTotal,
  type HedefState,
} from "@/lib/games/hedef"
import { formatScore } from "@/lib/games/meta"
import type { HedefPuzzle } from "@/lib/games/types"
import { loadDataset } from "@/pipeline/games/dataset"
import {
  HEDEF_CLUB_GAP_DAYS,
  HEDEF_PAIR_GAP_DAYS,
  HEDEF_TARGET_GAP_DAYS,
  HEDEF_TOP_CLUBS,
  HEDEF_TOP_SHARE,
  hedefCheck,
  hedefFresh,
  hedefCombos,
  hedefContext,
  hedefKnown,
  hedefStats,
  hedefTotals,
} from "@/pipeline/games/hedef"
import { addDays, readSchedule } from "@/pipeline/games/schedule-file"

function puzzle(target: number): HedefPuzzle {
  return {
    club: { id: 1, name: "Kulüp" },
    stat: "goals",
    target,
    values: { 10: 40, 11: 30, 12: 30, 13: 25 },
    top: [],
    combo: [],
  }
}

function play(entry: HedefPuzzle, players: number[]): HedefState {
  return players.reduce((state, player) => hedefPick(entry, state, { player, name: String(player) }).state, hedefInitialState())
}

describe("hedef", () => {
  it("adds each pick's value and counts a player who never played there as 0", () => {
    const entry = puzzle(100)
    let state = play(entry, [10, 11])
    expect(hedefTotal(entry, state)).toBe(70)
    expect(hedefFinished(entry, state)).toBe(false)
    state = hedefPick(entry, state, { player: 99, name: "Yok" }).state
    expect(state.picks).toHaveLength(3)
    expect(hedefTotal(entry, state)).toBe(70)
    expect(hedefFinished(entry, state)).toBe(true)
    expect(hedefScore(entry, state)).toBe(70)
    expect(hedefPick(entry, state, { player: 13, name: "13" }).result).toBe("over")
    expect(hedefShareText(entry, state, 3, "https://x/hedef")).toBe(
      ["Hedef #3", "70/100", "🟩🟩🟩🟩🟩🟩🟩⬜⬜⬜", "https://x/hedef"].join("\n")
    )
    expect(formatScore("hedef", 70)).toBe("70/100")
  })

  it("rejects the same player twice without using a pick", () => {
    const entry = puzzle(100)
    const state = play(entry, [10])
    const outcome = hedefPick(entry, state, { player: 10, name: "10" })
    expect(outcome.result).toBe("duplicate")
    expect(outcome.state).toBe(state)
  })

  it("ends on an exact hit with 100", () => {
    const entry = puzzle(70)
    const state = play(entry, [10, 11])
    expect(hedefFinished(entry, state)).toBe(true)
    expect(hedefScore(entry, state)).toBe(100)
    expect(hedefBar(entry, state)).toBe("🟩".repeat(10))
  })

  it("allows going over and scores by distance from the target", () => {
    const entry = puzzle(60)
    const state = play(entry, [10, 11])
    expect(hedefOver(entry, state)).toBe(true)
    expect(hedefFinished(entry, state)).toBe(true)
    expect(hedefScore(entry, state)).toBe(83)
    expect(hedefShareText(entry, state, 1, "u")).toBe(["Hedef #1", "70/60", "🟩".repeat(8) + "⬜⬜", "u"].join("\n"))
    expect(hedefScore({ ...entry, target: 30 }, state)).toBe(0)
  })

  it("stops early after a pick", () => {
    const entry = puzzle(100)
    expect(hedefStop(entry, hedefInitialState())).toEqual(hedefInitialState())
    const state = hedefStop(entry, play(entry, [13]))
    expect(hedefFinished(entry, state)).toBe(true)
    expect(hedefScore(entry, state)).toBe(25)
    expect(hedefBar(entry, state)).toBe("🟩🟩⬜⬜⬜⬜⬜⬜⬜⬜")
  })

  it("scores 100 only for an exact hit and fills a square per ten points", () => {
    const entry = { ...puzzle(450), values: { 1: 449 } }
    const state = play(entry, [1])
    expect(hedefScore(entry, state)).toBe(99)
    expect(hedefBar(entry, state)).toBe("🟩".repeat(9) + "⬜")
    expect(hedefScore({ ...entry, values: { 1: 302 } }, state)).toBe(67)
  })

  it("finds every set of up to three known players on the target", () => {
    const known: Array<[number, number]> = [
      [1, 50],
      [2, 30],
      [3, 20],
      [4, 20],
      [5, 10],
    ]
    expect(hedefCombos(known, 50).map((combo) => combo.join("-"))).toEqual(["1", "2-3", "2-4", "3-4-5"])
    expect(hedefCombos(known, 130)).toEqual([])
  })

  it("uses the club size for recognisable players and assists", () => {
    expect(hedefKnown(141, 100, 0)).toBe(true)
    expect(hedefKnown(141, 99, 24)).toBe(false)
    expect(hedefKnown(2293, 80, 0)).toBe(true)
    expect(hedefKnown(2293, 79, 19)).toBe(false)
    expect(hedefKnown(2293, 10, 20)).toBe(true)
    expect(hedefStats(6890)).toEqual(["goals", "apps", "assists"])
    expect(hedefStats(2293)).toEqual(["goals", "apps"])
  })
})

describe("hedef schedule", () => {
  const data = loadDataset()
  const everyone = loadDataset(0)
  const context = hedefContext(data, everyone)
  const schedule = readSchedule<HedefPuzzle>("hedef")!
  const days = Object.entries(schedule.days)

  it("runs every day from 2026-12-08 to at least 2027-12-31", () => {
    expect(schedule.start).toBe("2026-12-08")
    days.forEach(([dateKey], index) => expect(dateKey).toBe(addDays(schedule.start, index)))
    expect(days.at(-1)![0] >= "2027-12-31").toBe(true)
  })

  it("matches the data with a valid target and an exact combo", () => {
    for (const [dateKey, entry] of days) expect([dateKey, hedefCheck(context, hedefFresh(context, entry))]).toEqual([dateKey, []])
  })

  it("counts pre-2000 transfers and returning players, with no points for an unused contract", () => {
    expect(hedefTotals(everyone, 449).apps.get(114619)).toBe(59) // Şenol Güneş
    for (const [club, apps] of [[36, 24], [114, 229], [141, 36], [449, 21], [924, 36], [1291, 0]]) {
      expect(hedefTotals(everyone, club).apps.get(6904) ?? 0, String(club)).toBe(apps)
    }
  })

  it("counts a new arrival’s appearances, goals and assists at his actual club", () => {
    const besiktas = hedefTotals(everyone, 114)
    const arrival = everyone.stints.find((s) => s.player === 357498 && s.season === 2026 && s.club === 114)!
    expect(arrival.goals).toBeGreaterThanOrEqual(14)
    for (const stat of ["apps", "goals", "assists"] as const) {
      expect(besiktas[stat].get(arrival.player)).toBe(arrival[stat])
    }
  })

  it("scores every recorded Süper Lig season through 2026/27 and refreshes the top 10", () => {
    for (const [dateKey, entry] of days.filter((_, index) => index % 20 === 0)) {
      const values: Record<string, number> = {}
      for (const stint of everyone.stints) {
        if (stint.club !== entry.club.id || stint.season < 1985 || stint.season > 2026) continue
        values[stint.player] = (values[stint.player] ?? 0) + stint[entry.stat]
      }
      const expected = Object.fromEntries(Object.entries(values).filter(([, value]) => value > 0))
      const fresh = hedefFresh(context, entry)
      expect(fresh.values, dateKey).toEqual(expected)
      expect(fresh.top.map(({ value }) => value), dateKey).toEqual(Object.values(expected).sort((a, b) => b - a).slice(0, 10))
      expect(hedefCheck(context, fresh), dateKey).toEqual([])
    }
  })

  it("keeps earlier players playable and the scheduled example solutions exact", () => {
    const earlier = new Set(everyone.stints.filter((stint) => stint.season < 2000).map((stint) => `${stint.club}:${stint.player}`))
    let kept = 0
    for (const [dateKey, entry] of days) {
      const fresh = hedefFresh(context, entry)
      expect(fresh.combo.reduce((sum, player) => sum + fresh.values[player.id], 0), dateKey).toBe(entry.target)
      kept += Object.keys(fresh.values).filter((id) => earlier.has(`${entry.club.id}:${id}`)).length
      for (const player of entry.combo) expect(earlier.has(`${entry.club.id}:${player.id}`), dateKey).toBe(false)
    }
    expect(kept).toBeGreaterThan(0)
  })

  it("never repeats a target within a year, a club and stat within 14 days or a club within 4 days", () => {
    days.forEach(([dateKey, entry], index) => {
      for (const [otherKey, other] of days.slice(Math.max(0, index - HEDEF_TARGET_GAP_DAYS), index)) {
        const same = other.club.id === entry.club.id && other.stat === entry.stat && other.target === entry.target
        expect(same, `${otherKey} ${dateKey}`).toBe(false)
      }
      for (const [otherKey, other] of days.slice(Math.max(0, index - HEDEF_PAIR_GAP_DAYS), index)) {
        expect(other.club.id === entry.club.id && other.stat === entry.stat, `${otherKey} ${dateKey}`).toBe(false)
      }
      for (const [otherKey, other] of days.slice(Math.max(0, index - HEDEF_CLUB_GAP_DAYS), index)) {
        expect(other.club.id === entry.club.id, `${otherKey} ${dateKey}`).toBe(false)
      }
    })
    expect(HEDEF_PAIR_GAP_DAYS).toBe(14)
    expect(HEDEF_CLUB_GAP_DAYS).toBe(4)
    expect(HEDEF_TARGET_GAP_DAYS).toBe(365)
  })

  it("puts Galatasaray, Fenerbahçe, Beşiktaş and Trabzonspor on at most 55% of days", () => {
    const top = days.filter(([, entry]) => HEDEF_TOP_CLUBS.includes(entry.club.id)).length
    expect(top / days.length).toBeLessThanOrEqual(HEDEF_TOP_SHARE)
  })
})
