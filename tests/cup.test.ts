import { describe, expect, it } from "vitest"
import { duelloShared, duelloSharedNation, type DuelloUlkeData } from "@/lib/games/duello"
import { kopruLink, kopruLinkLabel, kopruTeams } from "@/lib/games/kopru"
import { alfabeTable } from "@/pipeline/games/alfabe"
import { loadDataset, nationIndex, playerIndex, withCup } from "@/pipeline/games/dataset"
import { clubMembers, kesisimAnswers } from "@/pipeline/games/generate"
import { kopruSquads } from "@/pipeline/games/kopru"
import { addCupLineups, cupAppearances } from "@/pipeline/superlig/build-cup.mjs"
import { cupSeasons } from "@/pipeline/superlig/cup-seasons.mjs"

describe("Turkish Cup data", () => {
  it("finds Cup seasons in all divisions, omitting other competitions and years outside the game", () => {
    const options = `
      <option value="TRP&1984">1984</option>
      <option value="TRP&1985">1985</option>
      <option value="TR2&2020">League</option>
      <option selected="selected"value="TRP&amp;2019">2019</option>
      <option value="TRP&2027">2027</option>
    `
    expect(cupSeasons(options, 1985, 2026)).toEqual([1985, 2019])
  })

  it("fills lineup gaps once, without double counting a match listed in both sources", () => {
    const rows = [[1, 2004, 36, 1], [2, 2004, 36, 3]]
    addCupLineups(rows, [[1, 2004, 36, 101, [7, 8]], [2, 2004, 36, 102, [7]], [3, 2004, 36, 103, [8]]])
    expect(rows).toEqual([[1, 2004, 36, 2], [2, 2004, 36, 3], [3, 2004, 36, 1]])
    expect(() => addCupLineups([], [[1, 2004, 36, 101, [7, 7]]])).toThrow(/duplicate/)
    expect(() => addCupLineups([], [[1, 2004, 36, 101, []]])).toThrow(/Invalid/)
  })

  it("reads appearances, never bench or squad counts, and refuses a different competition", () => {
    const row = (id: number, apps: string) => `<tr>
      <td>15</td><td><a href="/name/profil/spieler/${id}">Player ${id}</a></td>
      <td>20</td><td></td><td>4</td>${apps}<td>-</td><td>-</td><td>-</td>
      <td>-</td><td>-</td><td>-</td><td>-</td><td>-</td><td>90</td></tr>`
    const html = `<meta property="og:url" content="https://www.transfermarkt.com/club/leistungsdaten/verein/36/reldata/TRP%262020/plus/1">
      <select><option value="TRP&2020" selected>Türkiye Kupası</option></select>
      <table class="items"><thead><tr>${"<th></th>".repeat(5)}<th><span title="Appearances"></span></th></tr></thead>
      <tbody>${row(1, "<td>1</td>")}${row(2, "<td>-</td>")}${row(3, '<td colspan="5">Not used</td>')}</tbody></table>`
    expect(cupAppearances(html, 2020, 36)).toMatchObject([{ id: "1", apps: 1 }])
    expect(() => cupAppearances(html.replace("TRP&2020", "TR1&2020"), 2020, 36)).toThrow(/competition/)
    expect(() => cupAppearances(html, 2021, 36)).toThrow(/table/)
    expect(() => cupAppearances(html, 2020, 141)).toThrow(/table/)
    const empty = html.split("<table")[0] + '<span class="empty">No information</span>'
    expect(cupAppearances(empty, 2020, 36)).toEqual([])
    expect(() => cupAppearances(empty.replace("TRP&2020", "TR1&2020"), 2020, 36)).toThrow(/table/)
    expect(() => cupAppearances(empty.replace("No information", ""), 2020, 36)).toThrow(/table/)
  })
})

describe("one appearance for club matching", () => {
  const league = loadDataset(0)
  const rosters = withCup(league)
  const members = clubMembers(rosters)
  const teams = kopruTeams(kopruSquads(rosters))
  const { nations, playersByNation } = nationIndex(rosters)
  const turkey = nations.find(([, label]) => label === "Türkiye")![0]
  const duello: DuelloUlkeData = {
    clubs: Object.fromEntries([...members].map(([club, ids]) => [club, [...ids]])),
    nations: playersByNation,
  }

  it("makes every eligible player available once in the country list and in the right Köprü squads", () => {
    const ids = [...rosters.byPlayer.keys()].sort((a, b) => a - b)
    expect(Object.values(playersByNation).flat().sort((a, b) => a - b)).toEqual(ids)
    const expected = new Set(rosters.stints.map(({ player, club, season }) => [player, club, season].join(":")))
    const actual = teams.squads.squads.flatMap(([club, season, ...players]) =>
      players.map((player) => [player, club, season].join(":"))
    )
    expect(actual.sort()).toEqual([...expected].sort())
  })

  it("accepts a single league match and a single Cup match in the same club-season", () => {
    // Michael Frey played once in the league. Uğur Kaan Yıldız played in the Cup against Sivas Belediyespor.
    const frey = 147043
    const yildiz = 700034
    expect(league.byPlayer.get(frey)).toContainEqual(expect.objectContaining({ club: 36, season: 2020, apps: 1 }))
    expect(league.byPlayer.get(yildiz)?.some((s) => s.club === 36 && s.season === 2020)).toBe(false)
    expect(rosters.byPlayer.get(yildiz)).toContainEqual(expect.objectContaining({ club: 36, season: 2020, apps: 1 }))
    const link = kopruLink(teams, frey, yildiz)
    expect(link).toEqual({ club: "Fenerbahçe", season: 2020, viaCup: true })
    expect(kopruLinkLabel(link!)).toBe("Fenerbahçe 2020/21 · Türkiye Kupası")
    expect(kopruLink(teams, frey, 10471)?.viaCup).toBeUndefined()
    expect(kesisimAnswers(members, { rows: [36], cols: [120] })[0]).toContain(yildiz)
    expect(duelloShared(duello, 36, 120)).toContain(yildiz)
    expect(duelloSharedNation(duello, 36, turkey)).toContain(yildiz)
    const table = alfabeTable(league, 36, rosters)
    for (const letter of ["U", "K", "Y"]) expect(table.ids.get(letter)).toContain(yildiz)
  })

  it("links two one-match players at a club in the second division", () => {
    // Both started at Gaziantep in the 2021/22 Cup (TFF 230914). Bursaspor were in the 1. Lig.
    const yuksek = 613725
    const sonmez = 160512
    expect(league.stints.some((s) => s.club === 20 && s.season === 2021)).toBe(false)
    for (const player of [yuksek, sonmez]) {
      expect(rosters.byPlayer.get(player)).toContainEqual({ player, club: 20, season: 2021, apps: 1, cupOnly: true })
    }
    expect(kopruLink(teams, yuksek, sonmez)).toEqual({ club: "Bursaspor", season: 2021, viaCup: true })
    expect(kesisimAnswers(members, { rows: [36], cols: [20] })[0]).toContain(yuksek)
    expect(duelloShared(duello, 36, 20)).toContain(yuksek)
    expect(duelloSharedNation(duello, 20, turkey)).toContain(yuksek)
    expect(alfabeTable(league, 20, rosters).ids.get("Y")).toContain(yuksek)
  })

  it("counts Sergen's substitute appearance at Şekerspor and excludes the unused bench", () => {
    // TFF match 276 against Gebzespor. Sergen replaced Musa Ballı at 70 minutes. Erdem Özgenç stayed on the bench.
    const seker = 5743
    const sergen = 6904
    const erdem = 58855
    expect(rosters.byPlayer.get(sergen)).toContainEqual({ player: sergen, club: seker, season: 2006, apps: 1, cupOnly: true })
    expect(kopruLink(teams, sergen, 10123)).toMatchObject({ season: 2006, viaCup: true }) // Nuri Çolak
    expect(duelloShared(duello, 114, seker)).toContain(sergen)
    expect(duelloShared(duello, 114, 1291)).not.toContain(sergen) // Siirt Jetpa was a contract only.
    expect(rosters.byPlayer.get(erdem)?.some((s) => s.club === seker && s.season === 2006)).toBe(false)
  })

  it("keeps verified appearances from historical match sheets when the club table is incomplete", () => {
    // TFF match 38019, Vanspor. Muammer Ziya Vural is listed as Muammer Vural in the player index.
    expect(rosters.byPlayer.get(682836)).toContainEqual({ player: 682836, club: 40181, season: 1997, apps: 1, cupOnly: true })
    expect(members.get(40181)?.has(682836)).toBe(true)
  })

  it("indexes a Cup-only player while leaving league-only games alone", () => {
    const player = 1223334
    expect(league.byPlayer.has(player)).toBe(false)
    expect(playerIndex(rosters).find(([id]) => id === player)?.[1]).toBe("Ada Yüzgeç")
    expect(duelloSharedNation(duello, 141, turkey)).toContain(player)
    expect(alfabeTable(league, 141, rosters).ids.get("Y")).toContain(player)
  })

  it("unifies two competitions once and never creates a link for an unused substitute", () => {
    const original = league.stints.find((s) => s.season === 2020 && s.club === 36)!
    const before = original.apps
    const combined = withCup(league, { rows: [[original.player, 2020, 36, 2], [6904, 2000, 1291, 0]], players: {} })
    const stints = combined.byPlayer.get(original.player)!.filter((s) => s.club === 36 && s.season === 2020)
    expect(stints).toMatchObject([{ apps: before + 2 }])
    expect(original.apps).toBe(before)
    expect(clubMembers(combined).get(1291)?.has(6904)).toBe(false)
  })
})
