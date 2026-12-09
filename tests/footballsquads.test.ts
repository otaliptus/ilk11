import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { pageSeason, parseDob, parseLeague, parseSquadPage } from "@/pipeline/europe/footballsquads.mjs"
import { candidates, fold, footballsquadsSquads, matcher, shared, syntheticId, unmatchedPersons } from "@/pipeline/europe/match.mjs"

const fixture = fs.readFileSync(path.join(__dirname, "fixtures/footballsquads-squad.html"), "utf8")

describe("footballsquads parser", () => {
  it("reads the squad and the players who left, without blank or re-registered rows", () => {
    const { squad, left } = parseSquadPage(fixture, 2005)
    expect(squad).toEqual([
      { name: "Víctor Valdés", pos: "G", dob: "1982-01-14", club: "Barcelona B" },
      { name: "Belletti", pos: "D", dob: "1976-06-20", club: "Villarreal" },
      { name: "Deco", pos: "M", dob: "1977-08-27", club: "FC Porto" },
      { name: "Ramón Masó", pos: "D", dob: null, club: "Barcelona B" },
    ])
    expect(left).toEqual([{ name: "Damiá", pos: "D", dob: "1982-04-15", club: "Racing Santander (On Loan)" }])
  })

  it("reads two-digit years so the player is at least 14", () => {
    expect(parseDob("24-06-87", 2005)).toBe("1987-06-24")
    expect(parseDob("01-02-03", 2019)).toBe("2003-02-01")
    expect(parseDob("01-02-03", 2005)).toBe("1903-02-01")
    expect(parseDob("", 2005)).toBeNull()
  })

  it("reads seasons and club links", () => {
    expect(pageSeason("spain/2005-2006/spalali.htm")).toBe(2005)
    expect(pageSeason("norway/2019/norelite.htm")).toBe(2018)
    const league = '<div id="main"><h5><a href="laliga/barce.htm">Barcelona</a></h5><h5><a href="laliga/betis.htm">Betis</a></h5></div>'
    expect(parseLeague(league, "spain/2005-2006/spalali.htm")).toEqual([
      { name: "Barcelona", page: "spain/2005-2006/laliga/barce.htm" },
      { name: "Betis", page: "spain/2005-2006/laliga/betis.htm" },
    ])
  })
})

describe("footballsquads matcher", () => {
  const dataset = new Map([
    [3, { name: "Juliano Belletti", dob: "1976-06-20", nat: ["Brazil"], pos: "Right-Back" }],
    [4, { name: "Deco", dob: "1977-08-27", nat: ["Portugal"], pos: "Attacking Midfield" }],
    [5, { name: "José Abella", dob: "1982-04-15", nat: ["Spain"], pos: "Right-Back" }],
    [6, { name: "Jordi Masó", dob: "1981-03-02", nat: ["Spain"], pos: "Centre-Back" }],
    [9, { name: "Vieirinha", dob: "1986-01-24", nat: ["Portugal"], pos: "Right-Back" }],
    [10, { name: "Maxi López", dob: "1984-04-03", nat: ["Argentina"], pos: "Centre-Forward" }],
  ])
  const births = { ids: { 7: { dob: ["1984-05-09"], name: "Ramón Masó", alts: [], nat: "Spain" }, 8: { dob: ["1976-06-20"], name: "Carlos Bel", alts: [], nat: "" } } }
  const people = candidates(dataset, births)
  const known = new Map([[131, new Map([[5, new Set([2004])], [7, new Set([2004])], [10, new Set([2003])]])]])
  const { find } = matcher(people, known)

  it("folds accents and letters that do not decompose", () => {
    expect(fold("Víctor Valdés")).toBe("victor valdes")
    expect(fold("Ståle Solbakken-Øygarden")).toBe("stale solbakken oygarden")
    expect(fold("Łukasz Fabiański")).toBe("lukasz fabianski")
  })

  it("matches the date of birth, or day and month swapped, and a name token", () => {
    expect(find({ name: "Belletti", dob: "1976-06-20" }, 131)).toEqual({ id: 3, tier: 1 })
    expect(find({ name: "Deco", dob: "1977-08-27" }, 131)).toEqual({ id: 4, tier: 1 })
    expect(find({ name: "Maxi López", dob: "1984-03-04" }, 131)).toEqual({ id: 10, tier: 1 })
    expect(find({ name: "Maxi López", dob: "1984-03-04" }, 418)).toBeNull()
    expect(shared("Erik Johansson", "Erik Berg")).toBe(0)
    expect(find({ name: "Belletti", dob: "1976-06-21" }, 131)).toBeNull()
  })

  it("matches the date of birth and a token spelled differently, then the full name at the club", () => {
    expect(find({ name: "Vierinha", dob: "1986-01-24" }, 131)).toEqual({ id: 9, tier: 2 })
    expect(find({ name: "Damiá", dob: "1982-04-15" }, 131)).toBeNull()
    expect(find({ name: "Ramón Masó", dob: null }, 131)).toEqual({ id: 7, tier: 3 })
    expect(find({ name: "Ramón Masó", dob: null }, 418)).toBeNull()
    expect(find({ name: "Ramón Masó", dob: "1990-01-01" }, 131)).toBeNull()
  })

  it("does not count evidence from the measured season", () => {
    expect(matcher(people, known, 2004).find({ name: "Ramón Masó", dob: null }, 131)).toBeNull()
  })

  it("keeps unmatched players at two or more clubs with a stable negative id", () => {
    const rows = [
      { club: 1, season: 2001, name: "Pitu", pos: "M", dob: "1983-11-24" },
      { club: 2, season: 2003, name: "Pitu Ramírez", pos: "M", dob: "1983-11-24" },
      { club: 2, season: 2003, name: "Lone", pos: "F", dob: "1980-01-01" },
    ]
    const persons = unmatchedPersons(rows)
    const id = syntheticId("Pitu", "1983-11-24")
    expect(id).toBeLessThan(0)
    expect(persons.get("Pitu|1983-11-24")).toEqual({ id, name: "Pitu" })
    expect(persons.get("Pitu Ramírez|1983-11-24")).toEqual({ id, name: "Pitu" })
    expect(persons.has("Lone|1980-01-01")).toBe(false)
    const { squads, counts } = footballsquadsSquads([{ club: 131, season: 2005, name: "Deco", pos: "M", dob: "1977-08-27" }, ...rows], people, known)
    expect(squads.get("131 2005")).toEqual([{ id: 4, name: "Deco", nat: ["Portugal"], pos: "Attacking Midfield", apps: null }])
    expect(squads.get("2 2003")).toEqual([{ id, name: "Pitu", nat: [], pos: "Midfield", apps: null }])
    expect(counts).toMatchObject({ rows: 4, tier1: 1, synthetic: 2, dropped: 1 })
  })
})
