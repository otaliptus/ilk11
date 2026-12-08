import { describe, expect, it } from "vitest"
import { type Career, kariyerGaps } from "@/pipeline/games/generate"
import type { KariyerRow } from "@/lib/games/types"

const row = (from: number, to: number, club: string): KariyerRow => ({ from, to, club, apps: 10, goals: 0 })
const league = new Map([2001, 2002, 2003, 2004, 2005].map((season) => [season, new Set([1, 2])]))
const move = (date: string, club: number, name: string, turkish = true, special = false) => ({ date, club, name, turkish, special })

describe("kariyer gaps", () => {
  it("has no gap for a continuous career", () => {
    expect(kariyerGaps([row(2001, 2003, "A"), row(2003, 2005, "B")], { moves: [] }, league)).toEqual([])
  })

  it("labels a spell abroad", () => {
    const career: Career = { moves: [move("2001-07-01", 1, "A"), move("2002-07-01", 9, "Porto", false), move("2004-07-01", 2, "B")] }
    expect(kariyerGaps([row(2001, 2002, "A"), row(2004, 2005, "B")], career, league)).toEqual([{ from: 2002, to: 2004, reason: "Yurt dışı" }])
  })

  it("labels a lower-league spell and retirement", () => {
    const lower: Career = { moves: [move("2001-07-01", 1, "A"), move("2002-07-01", 50, "Türk Telekom"), move("2003-07-01", 1, "A")] }
    expect(kariyerGaps([row(2001, 2002, "A"), row(2003, 2004, "A")], lower, league)).toEqual([{ from: 2002, to: 2003, reason: "Alt lig" }])
    const retired: Career = { moves: [move("2001-07-01", 1, "A"), move("2002-07-01", 123, "Retired", false, true), move("2003-07-01", 2, "B")] }
    expect(kariyerGaps([row(2001, 2002, "A"), row(2003, 2004, "B")], retired, league)).toEqual([{ from: 2002, to: 2003, reason: "Emekli" }])
  })

  it("needs the injury history for a gap at a Süper Lig club, then labels it", () => {
    const career: Career = { moves: [move("2001-07-01", 1, "A")] }
    const rows = [row(2001, 2002, "A"), row(2003, 2004, "A")]
    expect(kariyerGaps(rows, career, league)).toBe("injuries")
    expect(kariyerGaps(rows, { ...career, injuries: [{ from: "2002-08-01", until: "2003-05-01" }] }, league)).toEqual([
      { from: 2002, to: 2003, reason: "Sakat" },
    ])
    expect(kariyerGaps(rows, { ...career, injuries: [] }, league)).toEqual([{ from: 2002, to: 2003, reason: "Forma giymedi" }])
  })
})
