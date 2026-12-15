#!/usr/bin/env node
// Parses cached Transfermarkt pages into data/europe/{players,stints}.json.
// With --partial, club seasons without a page take everyone the transfermarkt-datasets export (2012/13 on),
// FootballSquads squads or Wikidata club stints have there; data/europe/coverage.json lists them by source.
// Usage: node pipeline/europe/build.mjs [--partial | --refresh 2026]

import fs from "node:fs/promises"
import path from "node:path"
import { readDataset, readPlayers } from "./dataset.mjs"
import { readSquads, seasonSquad } from "./footballsquads.mjs"
import { candidates, footballsquadsSquads } from "./match.mjs"
import { pageFile, parseSquad, readPage } from "./parse.mjs"
import { BIRTHS, clubSeasons, readBirths, wikidataFile, wikidataPlayers } from "./wikidata.mjs"

const CACHE = path.resolve(process.env.TM_EUROPE_CACHE ?? "pipeline/.cache/tm-europe")
const DATASET = path.resolve(process.env.TM_DATASET ?? "pipeline/.cache/transfermarkt-datasets")
const WIKIDATA = path.resolve(process.env.WIKIDATA_CACHE ?? "pipeline/.cache/wikidata-europe")
const OUT = path.resolve(process.env.EUROPE_OUT ?? "data/europe")
export const EUROPE_FIRST = 1992
export const EUROPE_LAST = 2026
// Players with a season at one of the clubs from this season on are in the pool, with every season counted.
export const EUROPE_FROM = EUROPE_FIRST
const SOURCES = ["footballsquads", "wikidata", "dataset", "page"]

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

// Fills club seasons without a page with everyone the dataset, FootballSquads or Wikidata has at the club.
// Wikidata stints without dates join for players with nothing else at the club. Returns pages and coverage by club:
// seasons by their sources, "dataset" (the export has the league), "cups" (only cup and European games),
// "footballsquads" and "wikidata", joined with "+", or "missing".
export function fillGaps(gaps, squads, league, wikidata, footballsquads = new Map()) {
  const pages = []
  const coverage = {}
  const known = new Set()
  const fromWikidata = (stints, id) => ({ id, name: "", nat: [], ...stints.players.get(id), pos: "", apps: null })
  for (const [club, season] of gaps) {
    const key = `${club} ${season}`
    const games = squads.get(key) ?? []
    const listed = footballsquads.get(key) ?? []
    const stints = wikidata.get(club)
    const dated = [...(stints?.seasons ?? [])].filter(([, entry]) => entry.seasons.has(season)).map(([id]) => id)
    const ids = new Set(games.map((player) => player.id))
    const newListed = listed.filter((player) => !ids.has(player.id))
    for (const player of newListed) ids.add(player.id)
    const extra = dated.filter((id) => !ids.has(id)).map((id) => fromWikidata(stints, id))
    if (games.length) pages.push({ club, season, source: "dataset", squad: games })
    if (newListed.length) pages.push({ club, season, source: "footballsquads", squad: newListed })
    if (extra.length) pages.push({ club, season, source: "wikidata", squad: extra })
    for (const player of [...games, ...newListed, ...extra]) known.add(`${player.id} ${club}`)
    const sources = [
      games.length && (league.has(key) ? "dataset" : "cups"),
      listed.length && "footballsquads",
      dated.length && "wikidata",
    ].filter(Boolean)
    const kind = sources.join("+") || "missing"
    coverage[club] ??= {}
    coverage[club][kind] = [...(coverage[club][kind] ?? []), season]
  }
  for (const [club, stints] of wikidata) {
    const undated = [...stints.seasons].filter(([id, entry]) => entry.undated && !entry.seasons.size && !known.has(`${id} ${club}`))
    if (undated.length) pages.push({ club, season: null, source: "wikidata", squad: undated.map(([id]) => fromWikidata(stints, id)) })
  }
  return { pages, coverage }
}

// Players at each club by the other sources: club → Map(id → Set(season)); undated Wikidata stints count as season 0.
export function clubPlayers(pages, apps, wikidata) {
  const known = new Map()
  const add = (club, id, season) => {
    const players = known.get(club) ?? new Map()
    players.set(id, (players.get(id) ?? new Set()).add(season))
    known.set(club, players)
  }
  for (const { club, season, squad } of pages) for (const player of squad) add(club, player.id, season)
  for (const key of apps.keys()) {
    const [id, season, club] = key.split(" ").map(Number)
    add(club, id, season)
  }
  for (const [club, { seasons }] of wikidata) {
    for (const [id, entry] of seasons) {
      for (const season of entry.seasons) add(club, id, season)
      if (entry.undated) add(club, id, 0)
    }
  }
  return known
}

// FootballSquads squads (data/europe/footballsquads.json, cached pages) of club seasons without a page, matched to
// Transfermarkt ids by name and date of birth: "club season" → players.
async function footballsquadsGaps(gaps, pages, dataset, wikidata) {
  const open = new Set(gaps.map(([club, season]) => `${club} ${season}`))
  const squads = (await readSquads()).filter(({ club, season }) => open.has(`${club} ${season}`))
  if (!squads.length) {
    console.log("[europe] no FootballSquads pages")
    return new Map()
  }
  const names = new Map()
  for (const { squad } of pages) for (const player of squad) names.set(player.id, [player.name])
  for (const { players } of wikidata.values()) for (const [id, player] of players) names.set(id, [...(names.get(id) ?? []), player.name])
  const people = candidates(await readPlayers(DATASET).catch(() => new Map()), await readBirths(BIRTHS), names)
  const rows = squads.flatMap((page) => seasonSquad(page).map((player) => ({ ...player, club: page.club, season: page.season })))
  const { squads: listed, counts } = footballsquadsSquads(rows, people, clubPlayers(pages, dataset?.apps ?? new Map(), wikidata))
  console.log(`[europe] FootballSquads: ${squads.length} pages, ${JSON.stringify(counts)}`)
  return listed
}

async function writeData(players, stints) {
  await fs.writeFile(path.join(OUT, "players.json"), `${JSON.stringify(players)}\n`)
  await fs.writeFile(
    path.join(OUT, "stints.json"),
    `{"fields":["player","season","club","apps"],"rows":[\n${stints.map((stint) => JSON.stringify(stint)).join(",\n")}\n]}\n`
  )
}

// All club pages must be present. Keep the historical sources and undated stints intact.
async function refreshSeason(clubs, season) {
  if (season !== EUROPE_LAST) throw new Error(`Expected season ${EUROPE_LAST}`)
  const players = JSON.parse(await fs.readFile(path.join(OUT, "players.json"), "utf8"))
  const { rows } = JSON.parse(await fs.readFile(path.join(OUT, "stints.json"), "utf8"))
  const pages = []
  for (const club of clubs) {
    const squad = parseSquad(await readPage(pageFile(CACHE, club, season)))
    const prior = rows.filter((row) => row[1] === season && row[2] === club)
    if (prior.some(([id]) => !squad.some((player) => player.id === id))) {
      throw new Error(`Missing prior appearances at club ${club}`)
    }
    pages.push({ club, season, squad })
  }
  const fresh = europeData(pages)
  const stints = [...rows.filter((row) => row[1] !== season), ...fresh.stints]
  stints.sort((a, b) => a[0] - b[0] || (a[1] ?? 0) - (b[1] ?? 0) || a[2] - b[2])
  await writeData({ ...players, ...fresh.players }, stints)
  console.log(`[europe] refreshed ${season}: ${fresh.stints.length} player-club records`)
}

async function main() {
  const partial = process.argv.includes("--partial")
  const clubs = Object.keys(JSON.parse(await fs.readFile(path.join(OUT, "clubs.json"), "utf8"))).map(Number)
  const index = process.argv.indexOf("--refresh")
  if (index >= 0) return refreshSeason(clubs, Number(process.argv[index + 1]))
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
  const listed = await footballsquadsGaps(gaps, pages, dataset, wikidata)
  const filled = fillGaps(gaps, dataset ? datasetSquads(dataset) : new Map(), dataset?.league ?? new Set(), wikidata, listed)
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
  await writeData(players, stints)
  console.log(`[europe] pages=${pages.length} players=${Object.keys(players).length} stints=${stints.length}`)
}

if (import.meta.url === `file://${process.argv[1]}`) await main()
