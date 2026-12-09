import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { duelloShared } from "@/lib/games/duello"
import { foldName } from "@/lib/games/normalize"
import { type Europe, avrupaDuello, avrupaPlayers, avrupaTeams, loadEurope } from "@/pipeline/games/avrupa"
import { datasetSquads, europeData, fillGaps } from "@/pipeline/europe/build.mjs"
import { csvFields } from "@/pipeline/europe/dataset.mjs"
import { parseSquad } from "@/pipeline/europe/parse.mjs"
import { clubSeasons, dateSeason } from "@/pipeline/europe/wikidata.mjs"

const fixture = fs.readFileSync(path.join(__dirname, "fixtures/tm-europe-squad.html"), "utf8")

describe("avrupa parser", () => {
  it("reads players who appeared and skips unused and absent ones", () => {
    expect(parseSquad(fixture)).toEqual([
      { id: 292199, name: "Uğurcan Çakır", pos: "Goalkeeper", nat: ["Türkiye"], apps: 19 },
      { id: 787912, name: "El Chadaille Bitshiabu", pos: "Centre-Back", nat: ["France", "DR Congo"], apps: 1 },
    ])
  })

  it("tidies spaces in names", () => {
    const spaced = fixture.replaceAll('title="Uğurcan Çakır"', 'title="Uğurcan  Çakır "')
    expect(parseSquad(spaced)[0].name).toBe("Uğurcan Çakır")
  })

  it("reads an empty season and rejects other pages", () => {
    expect(parseSquad('<div><span class="empty">No information</span></div>')).toEqual([])
    expect(() => parseSquad("<html>blocked</html>")).toThrow()
  })
})

describe("avrupa dataset", () => {
  it("splits CSV lines with quotes, commas and empty fields", () => {
    expect(csvFields('"1","Hakan ""Kral"" Şükür","a, b",,"90"')).toEqual(["1", 'Hakan "Kral" Şükür', "a, b", "", "90"])
  })

  it("turns appearances into club season squads", () => {
    const squads = datasetSquads({
      apps: new Map([
        ["10 2014 141", 30],
        ["11 2014 141", 2],
        ["10 2015 46", 12],
      ]),
      players: new Map([[10, { name: "Wesley Sneijder", nat: ["Netherlands"], pos: "Attacking Midfield" }]]),
    })
    expect(squads.get("141 2014")).toEqual([
      { id: 10, name: "Wesley Sneijder", nat: ["Netherlands"], pos: "Attacking Midfield", apps: 30 },
      { id: 11, name: "11", nat: [], pos: "", apps: 2 },
    ])
    expect(squads.get("46 2015")).toHaveLength(1)
  })
})

describe("avrupa wikidata", () => {
  it("turns stint dates into seasons", () => {
    expect(dateSeason("2005-01-01T00:00:00Z", "9", false)).toBe(2005)
    expect(dateSeason("2008-01-01T00:00:00Z", "9", true)).toBe(2007)
    expect(dateSeason("2005-01-31T00:00:00Z", "11", false)).toBe(2004)
    expect(dateSeason("2005-07-01T00:00:00Z", "11", false)).toBe(2005)
    expect(dateSeason("2008-06-30T00:00:00Z", "11", true)).toBe(2007)
    expect(dateSeason("2008-12-31T00:00:00Z", "11", true)).toBe(2008)
    expect(dateSeason("2000-01-01T00:00:00Z", "8", false)).toBeNull()
  })

  it("reads a club's stints: open stints run to the next club, undated ones are kept apart", () => {
    const row = (tm: string, teamTm: string, start?: string, end?: string) => ({
      tm: { value: tm },
      team: { value: `Q${teamTm}` },
      teamTm: { value: teamTm },
      ...(start && { start: { value: `${start}-01-01T00:00:00Z` }, sp: { value: "9" } }),
      ...(end && { end: { value: `${end}-01-01T00:00:00Z` }, ep: { value: "9" } }),
    })
    const seasons = clubSeasons(
      {
        stints: [row("1", "141", "1999", "2003"), row("1", "141", "1999", "2003"), row("2", "141", "2004"), row("2", "46", "2007"), row("3", "141")],
        players: [],
      },
      141
    )
    expect([...seasons.get(1)!.seasons]).toEqual([1999, 2000, 2001, 2002])
    expect([...seasons.get(2)!.seasons]).toEqual([2004, 2005, 2006])
    expect(seasons.get(3)).toEqual({ seasons: new Set(), undated: true })
  })

  it("fills seasons without a page with everyone the dataset, FootballSquads or Wikidata has there", () => {
    const player = (id: number, apps: number | null) => ({ id, name: `P${id}`, nat: [], pos: "", apps })
    const squads = new Map([
      ["1 2013", [player(10, 30)]],
      ["2 2013", [player(11, 2)]],
    ])
    const wikidata = new Map([
      [
        2,
        {
          seasons: new Map([
            [11, { seasons: new Set([2013]), undated: false }],
            [12, { seasons: new Set([2005, 2013]), undated: false }],
            [13, { seasons: new Set<number>(), undated: true }],
          ]),
          players: new Map([[12, { name: "Twelve", nat: ["Brazil"] }]]),
        },
      ],
    ])
    const footballsquads = new Map([
      ["1 2013", [player(10, null), player(14, null)]],
      ["1 2001", [player(15, null)]],
    ])
    const { pages, coverage } = fillGaps(
      [
        [1, 2013],
        [1, 2001],
        [2, 2013],
        [2, 2005],
        [2, 1999],
      ],
      squads,
      new Set(["1 2013"]),
      wikidata,
      footballsquads
    )
    expect(coverage).toEqual({
      1: { "dataset+footballsquads": [2013], footballsquads: [2001] },
      2: { "cups+wikidata": [2013], wikidata: [2005], missing: [1999] },
    })
    expect(pages.map((page) => [page.club, page.season, page.source, page.squad.map((p: { id: number }) => p.id)])).toEqual([
      [1, 2013, "dataset", [10]],
      [1, 2013, "footballsquads", [14]],
      [1, 2001, "footballsquads", [15]],
      [2, 2013, "dataset", [11]],
      [2, 2013, "wikidata", [12]],
      [2, 2005, "wikidata", [12]],
      [2, null, "wikidata", [13]],
    ])
    const { stints } = europeData(pages)
    expect(stints).toEqual([
      [10, 2013, 1, 30],
      [11, 2013, 2, 2],
      [12, 2005, 2, null],
      [12, 2013, 2, null],
      [14, 2013, 1, null],
      [15, 2001, 1, null],
    ])
  })
})

describe("avrupa data", () => {
  const player = (id: number, apps: number, name = `P${id}`) => ({ id, name, pos: "Centre-Back", nat: ["Brazil"], apps })

  it("keeps players with a season from 1992/93 on, but not those with only undated stints", () => {
    const { players, stints } = europeData([
      { club: 1, season: 1995, squad: [player(10, 20), player(11, 30)] },
      { club: 2, season: 2001, squad: [player(10, 5, "Ten")] },
      { club: 1, season: 1999, squad: [player(11, 3)] },
      { club: 2, season: null, source: "wikidata", squad: [player(12, 0)] },
    ])
    expect(stints).toEqual([
      [10, 1995, 1, 20],
      [10, 2001, 2, 5],
      [11, 1995, 1, 30],
      [11, 1999, 1, 3],
    ])
    expect(players).toEqual({
      10: { name: "Ten", nat: ["Brazil"], pos: "Centre-Back" },
      11: { name: "P11", nat: ["Brazil"], pos: "Centre-Back" },
    })
  })

  const europe: Europe = {
    clubs: {
      1: { name: "Bayern Münih", tm: "FC Bayern Munich", aliases: ["Bayern München"] },
      2: { name: "Galatasaray", tm: "Galatasaray", aliases: [] },
      3: { name: "Ajax", tm: "Ajax Amsterdam", aliases: [] },
    },
    players: {
      10: { name: "Hakan Sukur", nat: ["Türkiye"], pos: "Centre-Forward" },
      11: { name: "Danilo", nat: ["Brazil"], pos: "Right-Back" },
      12: { name: "Danilo", nat: ["Brazil"], pos: "Defensive Midfield" },
      13: { name: "Old Boy", nat: ["Germany"], pos: "Goalkeeper" },
    },
    stints: [
      [10, 1995, 2, 30],
      [10, 2000, 2, 20],
      [10, 2001, 1, 5],
      [11, 2010, 3, 40],
      [12, 2015, 1, 10],
      [12, 2016, 1, 12],
      [13, 1996, 1, 34],
    ],
  }

  it("writes club → [player, apps] for the pool", () => {
    expect(avrupaDuello(europe).clubs).toEqual({
      1: [
        [13, 34],
        [12, 22],
        [10, 5],
      ],
      2: [[10, 50]],
      3: [[11, 40]],
    })
    expect(duelloShared(avrupaDuello(europe), 1, 2)).toEqual([10])
  })

  it("uses Süper Lig names and disambiguates duplicate names without naming a club", () => {
    expect(avrupaPlayers(europe, new Map([[10, "Hakan Şükür"]]))).toEqual([
      [11, "Danilo", "Brezilya · Sağ bek · 2010/11"],
      [12, "Danilo", "Brezilya · Ön libero · 2015-2017"],
      [10, "Hakan Şükür", ""],
      [13, "Old Boy", ""],
    ])
  })

  it("finds clubs by display, Transfermarkt and alias names, with Süper Lig names for Turkish clubs", () => {
    expect(avrupaTeams(europe, new Map([[2, "Galatasaray"]]))).toEqual([
      [3, "Ajax", ""],
      [3, "Ajax", "", "Ajax Amsterdam"],
      [1, "Bayern Münih", ""],
      [1, "Bayern Münih", "", "Bayern München"],
      [1, "Bayern Münih", "", "FC Bayern Munich"],
      [2, "Galatasaray", ""],
    ])
  })
})

describe("avrupa committed data", () => {
  const data = loadEurope()
  const duello = avrupaDuello(data)
  const club = (name: string) => Number(Object.entries(data.clubs).find(([, entry]) => entry.name === name)![0])
  const shared = (a: string, b: string) => duelloShared(duello, club(a), club(b)).map((id) => foldName(data.players[id].name))

  it("has 100 clubs, each with players", () => {
    expect(Object.keys(data.clubs)).toHaveLength(100)
    for (const id of Object.keys(data.clubs)) expect(duello.clubs[id]?.length).toBeGreaterThan(50)
  })

  it("finds well-known shared players, from 1992/93 on", () => {
    const expected: [string, string, string[]][] = [
      ["Real Madrid", "Juventus", ["Cristiano Ronaldo", "Zinédine Zidane"]],
      ["Barcelona", "Inter", ["Ronaldo", "Samuel Eto'o"]],
      ["Galatasaray", "Inter", ["Mauro Icardi", "Hakan Şükür"]],
      ["Fenerbahçe", "Porto", ["Raul Meireles"]],
      ["Beşiktaş", "Porto", ["Pepe", "Ricardo Quaresma"]],
      ["Ajax", "Barcelona", ["Frenkie de Jong", "Marc Overmars"]],
    ]
    for (const [a, b, players] of expected) expect(shared(a, b)).toEqual(expect.arrayContaining(players.map(foldName)))
  })
})
