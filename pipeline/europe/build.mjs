#!/usr/bin/env node
// Parses cached Transfermarkt pages into data/europe/{players,stints}.json.
// With --partial, club seasons without a page come from the transfermarkt-datasets export (2012/13 on, complete
// where it has the club's league), then from Wikidata club stints; data/europe/coverage.json lists them by source.
// Usage: node pipeline/europe/build.mjs [--partial]

import fs from "node:fs/promises"
import path from "node:path"
import { readDataset } from "./dataset.mjs"
import { pageFile, parseSquad, readPage } from "./parse.mjs"
import { clubSeasons, wikidataFile, wikidataPlayers } from "./wikidata.mjs"

const CACHE = path.resolve(process.env.TM_EUROPE_CACHE ?? "pipeline/.cache/tm-europe")
const DATASET = path.resolve(process.env.TM_DATASET ?? "pipeline/.cache/transfermarkt-datasets")
const WIKIDATA = path.resolve(process.env.WIKIDATA_CACHE ?? "pipeline/.cache/wikidata-europe")
const OUT = path.resolve(process.env.EUROPE_OUT ?? "data/europe")
export const EUROPE_FIRST = 1992
export const EUROPE_LAST = 2026
// Players who appeared from this season on are in the pool, with every season from EUROPE_FIRST.
export const EUROPE_FROM = 2000
const SOURCES = ["wikidata", "dataset", "page"]

// pages: [{ club, season, source, squad }]; season null: Wikidata stint without dates; apps null: count unknown.
// → players (name, nat, pos from the best source, then the latest season) and stints [player, season, club, apps].
export function europeData(pages) {
  const best = new Map()
  const stints = new Map()
  for (const { club, season, source = "page", squad } of pages) {
    for (const player of squad) {
      const key = `${player.id} ${season} ${club}`
      const count = stints.get(key)?.[3] ?? null
      stints.set(key, [player.id, season, club, player.apps === null ? count : Math.max(count ?? 0, player.apps)])
      const rank = [SOURCES.indexOf(source), season ?? 0]
      const known = best.get(player.id)
      if (!known || rank[0] > known.rank[0] || (rank[0] === known.rank[0] && rank[1] >= known.rank[1])) {
        best.set(player.id, { rank, name: player.name, nat: player.nat, pos: player.pos })
      }
    }
  }
  const rows = [...stints.values()]
  // A few Wikidata players have no English name; they cannot be guessed, so they are left out.
  const named = (id) => /\D/.test(best.get(id).name ?? "")
  const pool = new Set(rows.filter(([player, season]) => season !== null && season >= EUROPE_FROM && named(player)).map(([player]) => player))
  const sorted = rows.filter(([player]) => pool.has(player)).sort((a, b) => a[0] - b[0] || (a[1] ?? 0) - (b[1] ?? 0) || a[2] - b[2])
  const players = Object.fromEntries(
    [...pool].sort((a, b) => a - b).map((id) => {
      const { name, nat, pos } = best.get(id)
      return [id, { name, nat, pos }]
    })
  )
  return { players, stints: sorted }
}

// Squads from the dataset by "club season". `league`: the club's league is in the export, so the season is
// complete apart from competitions the export lacks; otherwise it has only cup and European games.
export function datasetSquads({ apps, players }) {
  const squads = new Map()
  for (const [key, count] of apps) {
    const [id, season, club] = key.split(" ").map(Number)
    const info = players.get(id) ?? { name: String(id), nat: [], pos: "" }
    const squad = squads.get(`${club} ${season}`) ?? []
    squad.push({ id, ...info, apps: count })
    squads.set(`${club} ${season}`, squad)
  }
  return squads
}

// Fills club seasons without a page: dataset seasons with the league, else dataset games plus Wikidata, else Wikidata.
// Wikidata stints without dates join for players with nothing else at the club. Returns pages and coverage by club.
export function fillGaps(gaps, squads, league, wikidata) {
  const pages = []
  const coverage = {}
  const known = new Set()
  const fromWikidata = (stints, id) => ({ id, name: "", nat: [], ...stints.players.get(id), pos: "", apps: null })
  for (const [club, season] of gaps) {
    const games = squads.get(`${club} ${season}`) ?? []
    const stints = wikidata.get(club)
    const ids = new Set(games.map((player) => player.id))
    const extra = league.has(`${club} ${season}`)
      ? []
      : [...(stints?.seasons ?? [])].filter(([id, entry]) => entry.seasons.has(season) && !ids.has(id)).map(([id]) => fromWikidata(stints, id))
    if (games.length) pages.push({ club, season, source: "dataset", squad: games })
    if (extra.length) pages.push({ club, season, source: "wikidata", squad: extra })
    for (const player of [...games, ...extra]) known.add(`${player.id} ${club}`)
    let kind = "missing"
    if (games.length && league.has(`${club} ${season}`)) kind = "dataset"
    else if (games.length && extra.length) kind = "dataset+wikidata"
    else if (games.length) kind = "partial"
    else if (extra.length) kind = "wikidata"
    coverage[club] ??= { dataset: [], "dataset+wikidata": [], partial: [], wikidata: [], missing: [] }
    coverage[club][kind].push(season)
  }
  for (const [club, stints] of wikidata) {
    const undated = [...stints.seasons].filter(([id, entry]) => entry.undated && !entry.seasons.size && !known.has(`${id} ${club}`))
    if (undated.length) pages.push({ club, season: null, source: "wikidata", squad: undated.map(([id]) => fromWikidata(stints, id)) })
  }
  return { pages, coverage }
}

async function main() {
  const partial = process.argv.includes("--partial")
  const clubs = Object.keys(JSON.parse(await fs.readFile(path.join(OUT, "clubs.json"), "utf8"))).map(Number)
  const pages = []
  const gaps = []
  const known = new Set()
  for (const club of clubs) {
    for (let season = EUROPE_FIRST; season <= EUROPE_LAST; season += 1) {
      let html
      try {
        html = await readPage(pageFile(CACHE, club, season))
      } catch {
        gaps.push([club, season])
        continue
      }
      const squad = parseSquad(html)
      for (const player of squad) known.add(`${player.id} ${club}`)
      pages.push({ club, season, squad })
    }
  }
  if (gaps.length) {
    console.log(`[europe] ${gaps.length} pages not fetched yet`)
    if (!partial) process.exit(1)
  }
  const gapClubs = new Set(gaps.map(([club]) => club))
  const dataset = gaps.length ? await readDataset(DATASET, new Set(clubs)).catch(() => null) : null
  if (gaps.length && !dataset) console.log(`[europe] no dataset in ${DATASET}`)
  const wikidata = new Map()
  for (const club of gapClubs) {
    try {
      const file = JSON.parse(await fs.readFile(wikidataFile(WIKIDATA, club), "utf8"))
      const seasons = clubSeasons(file, club)
      // Players already known at the club from pages need no undated stint.
      for (const [id, entry] of seasons) if (known.has(`${id} ${club}`)) entry.undated = false
      wikidata.set(club, { seasons, players: wikidataPlayers(file) })
    } catch {
      console.log(`[europe] no Wikidata for club ${club}`)
    }
  }
  const filled = fillGaps(gaps, dataset ? datasetSquads(dataset) : new Map(), dataset?.league ?? new Set(), wikidata)
  pages.push(...filled.pages)
  const counts = {}
  for (const kinds of Object.values(filled.coverage)) for (const [kind, seasons] of Object.entries(kinds)) counts[kind] = (counts[kind] ?? 0) + seasons.length
  if (gaps.length) console.log(`[europe] club seasons without a page: ${JSON.stringify(counts)}`)
  await fs.writeFile(
    path.join(OUT, "coverage.json"),
    `{${Object.entries(filled.coverage)
      .map(([club, kinds]) => `\n${JSON.stringify(String(club))}: ${JSON.stringify(Object.fromEntries(Object.entries(kinds).filter(([, list]) => list.length)))}`)
      .join(",")}\n}\n`
  )
  const { players, stints } = europeData(pages)
  await fs.writeFile(path.join(OUT, "players.json"), `${JSON.stringify(players)}\n`)
  await fs.writeFile(
    path.join(OUT, "stints.json"),
    `{"fields":["player","season","club","apps"],"rows":[\n${stints.map((stint) => JSON.stringify(stint)).join(",\n")}\n]}\n`
  )
  console.log(`[europe] pages=${pages.length} players=${Object.keys(players).length} stints=${stints.length}`)
}

if (import.meta.url === `file://${process.argv[1]}`) await main()
