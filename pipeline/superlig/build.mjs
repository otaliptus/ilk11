#!/usr/bin/env node
// Parses cached Transfermarkt pages into data/superlig/*.json.
// Usage: node pipeline/superlig/build.mjs [--refresh 2026]

import fs from "node:fs/promises"
import path from "node:path"
import { parseFixtures } from "./fixtures.mjs"
import * as cheerio from "cheerio"

const CACHE = path.resolve(process.env.TM_CACHE ?? "pipeline/.cache/tm")
const OUT = path.resolve(process.env.SUPERLIG_OUT ?? "data/superlig")

// Display names where Transfermarkt drops Turkish letters or uses an old name.
const CLUB_NAMES = {
  126: "Çaykur Rizespor",
  518: "Sarıyer",
  2330: "Karşıyaka",
  3202: "Bakırköyspor",
  5743: "Şekerspor",
  12452: "Kahramanmaraşspor",
  23766: "Petrol Ofisi",
  45468: "Aydınspor",
  740: "Yimpaş Yozgatspor",
  820: "Gençlerbirliği",
  825: "Eskişehirspor",
  845: "Diyarbakırspor",
  924: "İstanbulspor",
  1506: "Kardemir Karabükspor",
  1511: "Akçaabat Sebatspor",
  2292: "Elazığspor",
  2375: "Altay",
  2944: "Ankaraspor",
  3216: "Mersin İdmanyurdu",
  6890: "Başakşehir",
  6646: "Fatih Karagümrük",
  6894: "Kayseri Erciyesspor",
  10484: "Kasımpaşa",
  19771: "Akhisarspor",
  19789: "Yeni Malatyaspor",
  20698: "Balıkesirspor",
  37951: "Çorum FK",
}

const int = (text) => {
  const value = Number(String(text ?? "").replace(/[^\d-]/g, ""))
  return Number.isFinite(value) && String(text ?? "").trim() !== "-" ? value : 0
}

export function parseTable(html, season) {
  const $ = cheerio.load(html)
  const rows = []
  $("table.items tbody tr").each((_, tr) => {
    const cells = $(tr).children("td")
    if (cells.length < 10) return
    const link = $(cells[2]).find(`a[href*="/spielplan/verein/"]`).first()
    const href = link.attr("href") ?? ""
    const id = href.match(/\/verein\/(\d+)\//)?.[1]
    if (!id) return
    const [gf, ga] = $(cells[7]).text().trim().split(":").map(int)
    rows.push({
      pos: int($(cells[0]).clone().children().remove().end().text()),
      club: id,
      name: link.text().trim(),
      slug: href.split("/")[1],
      p: int($(cells[3]).text()),
      w: int($(cells[4]).text()),
      d: int($(cells[5]).text()),
      l: int($(cells[6]).text()),
      gf,
      ga,
      pts: int($(cells[9]).text()),
    })
  })
  if (rows.length < 16) throw new Error(`table ${season}: ${rows.length} rows`)
  return rows
}

export function parseClub(html) {
  const $ = cheerio.load(html)
  const players = []
  $("table.items > tbody > tr").each((_, tr) => {
    const cells = $(tr).children("td")
    const link = $(cells[1]).find(`a[href*="/profil/spieler/"]`).first()
    const id = (link.attr("href") ?? "").match(/\/spieler\/(\d+)/)?.[1]
    if (!id) return
    const position = $(cells[1]).find("table.inline-table tr").eq(1).text().trim()
    const nat = $(cells[3])
      .find("img.flaggenrahmen")
      .map((__, img) => $(img).attr("title"))
      .get()
    const unused = Number($(cells[5]).attr("colspan") ?? 1) > 1
    const stat = (index) => (unused ? 0 : int($(cells[index]).text()))
    players.push({
      id,
      name: link.attr("title") || link.text().trim(),
      position,
      nat,
      number: int($(cells[0]).text()) || null,
      age: int($(cells[2]).text()) || null,
      apps: stat(5),
      goals: stat(6),
      assists: stat(7),
      yellow: stat(8),
      secondYellow: stat(9),
      red: stat(10),
      subsOn: stat(11),
      subsOff: stat(12),
      minutes: unused ? 0 : int($(cells[cells.length - 1]).text()),
    })
  })
  return players
}

// Refresh only the latest season. Validate the three feeds together before replacing any data.
async function mergeSeason(season, clubs, players, stints, tables) {
  const read = async (name) => JSON.parse(await fs.readFile(path.join(OUT, name), "utf8"))
  const history = await read("tables.json")
  if (history.at(-1).season !== season || tables.length !== 1) throw new Error("Expected the latest season only")
  const fixtures = parseFixtures(await fs.readFile(path.join(CACHE, `fixtures-${season}.html`), "utf8"), season)
  const previous = await read("fixtures.json")
  const ids = new Set(fixtures.map((game) => game.match))
  const lostFixture = previous.some((game) => game.season === season && !ids.has(game.match))
  if (!fixtures.length || ids.size !== fixtures.length || lostFixture || fixtures.some((game) => !game.date)) {
    throw new Error("Missing, undated or repeated fixtures")
  }
  const rows = tables[0].rows
  const clubsInTable = new Set(rows.map((row) => row.club))
  if (
    clubsInTable.size !== rows.length ||
    history.at(-1).rows.some((row) => !clubsInTable.has(row.club)) ||
    rows.reduce((n, row) => n + row.p, 0) !== fixtures.length * 2
  ) {
    throw new Error("Incomplete table or fixtures")
  }
  for (const row of rows) {
    const club = Number(row.club)
    const games = fixtures.filter((game) => game.home === club || game.away === club)
    const starts = stints.filter((s) => s[2] === club).reduce((sum, s) => sum + s[3] - s[11], 0)
    const scores = games.map((g) => g.home === club ? [g.hg, g.ag] : [g.ag, g.hg])
    if (
      starts !== row.p * 11 ||
      games.length !== row.p ||
      scores.filter(([a, b]) => a > b).length !== row.w ||
      scores.filter(([a, b]) => a === b).length !== row.d ||
      scores.filter(([a, b]) => a < b).length !== row.l ||
      scores.reduce((sum, [a]) => sum + a, 0) !== row.gf ||
      scores.reduce((sum, [, b]) => sum + b, 0) !== row.ga
    ) {
      throw new Error(`Incomplete or inconsistent results for ${club}`)
    }
  }
  const previousStints = (await read("stints.json")).rows
  const appearances = new Set(stints.map(([id, , club]) => `${id}:${club}`))
  const missing = previousStints.some(([id, year, club]) => year === season && !appearances.has(`${id}:${club}`))
  if (appearances.size !== stints.length || missing) throw new Error("Missing or duplicate player-club records")
  stints.push(...previousStints.filter((row) => row[1] < season))
  tables.unshift(...history.slice(0, -1))
  for (const [id, info] of Object.entries(await read("clubs.json"))) clubs[id] ??= info
  for (const [id, info] of Object.entries(await read("players.json"))) players[id] ??= info
  return [...previous.filter((game) => game.season < season), ...fixtures]
}

async function main() {
  const index = process.argv.indexOf("--refresh")
  const refresh = index < 0 ? null : Number(process.argv[index + 1])
  const files = await fs.readdir(CACHE)
  const seasons = files
    .map((file) => file.match(/^table-(\d{4})\.html$/)?.[1])
    .filter(Boolean)
    .map(Number)
    .filter((season) => refresh === null || season === refresh)
    .sort((a, b) => a - b)

  const clubs = {}
  const players = {}
  const stints = []
  const tables = []
  const warnings = []

  for (const season of seasons) {
    const table = parseTable(await fs.readFile(path.join(CACHE, `table-${season}.html`), "utf8"), season)
    tables.push({ season, rows: table.map(({ name, slug, ...row }) => row) })
    for (const row of table) {
      const file = path.join(CACHE, `club-${season}-${row.club}.html`)
      let html
      try {
        html = await fs.readFile(file, "utf8")
      } catch {
        throw new Error(`missing ${file}`)
      }
      clubs[row.club] = { name: CLUB_NAMES[row.club] ?? row.name, slug: row.slug, last: season }
      const squad = parseClub(html)
      let apps = 0
      let subsOn = 0
      let goals = 0
      for (const player of squad) {
        apps += player.apps
        subsOn += player.subsOn
        goals += player.goals
        const known = players[player.id]
        if (!known || season >= known.last) {
          players[player.id] = { name: player.name, nat: player.nat, pos: player.position, last: season }
        }
        if (player.apps > 0) {
          stints.push([
            Number(player.id),
            season,
            Number(row.club),
            player.apps,
            player.goals,
            player.assists,
            player.minutes,
            player.number,
            player.yellow,
            player.secondYellow,
            player.red,
            player.subsOn,
            player.subsOff,
            player.age,
          ])
        }
      }
      const starts = apps - subsOn
      if (Math.abs(starts - row.p * 11) > 11) warnings.push(`${season} ${row.name}: starts ${starts} vs ${row.p * 11}`)
      if (goals > row.gf) warnings.push(`${season} ${row.name}: goals ${goals} > gf ${row.gf}`)
      if (squad.length < 15) warnings.push(`${season} ${row.name}: squad ${squad.length}`)
    }
  }

  if (!tables.length) throw new Error("No cached season tables")
  if (refresh !== null) {
    if (warnings.length) throw new Error(warnings.join("\n"))
    const fixtures = await mergeSeason(refresh, clubs, players, stints, tables)
    const through = fixtures.filter((game) => game.season === refresh).map((game) => game.date).sort().at(-1)
    if (!through) throw new Error("Missing match date")
    await fs.writeFile(path.join(OUT, "snapshot.json"), `${JSON.stringify({ season: refresh, through })}\n`)
    await fs.writeFile(path.join(OUT, "fixtures.json"), `[\n${fixtures.map((row) => JSON.stringify(row)).join(",\n")}\n]\n`)
  }
  const usedPlayers = new Set(stints.map((stint) => String(stint[0])))
  const playerList = Object.fromEntries(
    Object.entries(players)
      .filter(([id]) => usedPlayers.has(id))
      .map(([id, { last, ...player }]) => [id, player])
  )
  const clubList = Object.fromEntries(Object.entries(clubs).map(([id, { name, slug }]) => [id, { name, slug }]))

  stints.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2])

  await fs.mkdir(OUT, { recursive: true })
  await fs.writeFile(path.join(OUT, "tables.json"), `${JSON.stringify(tables)}\n`)
  await fs.writeFile(path.join(OUT, "clubs.json"), `${JSON.stringify(clubList, null, 1)}\n`)
  await fs.writeFile(path.join(OUT, "players.json"), `${JSON.stringify(playerList)}\n`)
  await fs.writeFile(
    path.join(OUT, "stints.json"),
    `{"fields":["player","season","club","apps","goals","assists","minutes","number","yellow","secondYellow","red","subsOn","subsOff","age"],"rows":[\n${stints
      .map((stint) => JSON.stringify(stint))
      .join(",\n")}\n]}\n`
  )

  console.log(
    `[build] seasons=${seasons[0]}-${seasons.at(-1)} clubs=${Object.keys(clubList).length} players=${Object.keys(playerList).length} stints=${stints.length}`
  )
  for (const warning of warnings) console.log(`[build] warn ${warning}`)
}

if (import.meta.url === `file://${process.argv[1]}`) await main()
