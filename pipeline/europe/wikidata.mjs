#!/usr/bin/env node
// Wikidata club stints (P54 with start/end qualifiers), by Transfermarkt ids, for club seasons without a page or dataset season.
// Fetch: node pipeline/europe/wikidata.mjs [--refresh] — one query pair per club, 2 s apart, cached in pipeline/.cache/wikidata-europe.
import fs from "node:fs/promises"
import path from "node:path"
import { setTimeout as sleep } from "node:timers/promises"

const ENDPOINT = "https://query.wikidata.org/sparql"
const UA = "club-stints-script/1.0 (football data research)"
export const CURRENT_SEASON = 2026
// An open stint with no later club counts for at most this many seasons: Wikidata leaves many old stints open.
export const OPEN_STINT_SEASONS = 5

// Every club stint (national teams left out) of players who played for the club, with date precision.
const stintsQuery = (club) => `SELECT ?tm ?team ?teamTm ?start ?sp ?end ?ep WHERE {
  ?club wdt:P7223 "${club}" .
  ?player p:P54/ps:P54 ?club ; wdt:P2446 ?tm .
  ?player p:P54 ?st . ?st ps:P54 ?team .
  FILTER NOT EXISTS { ?team wdt:P31/wdt:P279* wd:Q6979593 }
  OPTIONAL { ?team wdt:P7223 ?teamTm }
  OPTIONAL { ?st pqv:P580 ?sv . ?sv wikibase:timeValue ?start ; wikibase:timePrecision ?sp }
  OPTIONAL { ?st pqv:P582 ?ev . ?ev wikibase:timeValue ?end ; wikibase:timePrecision ?ep }
}`

const playersQuery = (club) => `SELECT ?tm (SAMPLE(?label) AS ?name) (SAMPLE(?countryLabel) AS ?nat) WHERE {
  ?club wdt:P7223 "${club}" .
  ?player p:P54/ps:P54 ?club ; wdt:P2446 ?tm .
  OPTIONAL { ?player rdfs:label ?label FILTER(LANG(?label) = "en") }
  OPTIONAL { ?player wdt:P27 ?country . ?country rdfs:label ?countryLabel FILTER(LANG(?countryLabel) = "en") }
} GROUP BY ?tm`

async function query(sparql) {
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      const res = await fetch(`${ENDPOINT}?query=${encodeURIComponent(sparql)}`, {
        headers: { Accept: "application/sparql-results+json", "User-Agent": UA },
        signal: AbortSignal.timeout(60_000),
      })
      if (res.ok) return (await res.json()).results.bindings
      console.error(`[wikidata] ${res.status} (attempt ${attempt})`)
    } catch (error) {
      console.error(`[wikidata] ${error.message} (attempt ${attempt})`)
    }
    await sleep(attempt * 30_000)
  }
  throw new Error("wikidata query failed")
}

const value = (row, key) => row[key]?.value

// Season of a date: a start counts from the season it falls in (June on: the coming season); an end counts
// up to the season before it unless it is September on. Year-only dates: start Y is Y/Y+1, end Y is Y-1/Y.
export function dateSeason(date, precision, end) {
  if (!date || Number(precision) < 9) return null
  const [year, month] = date.replace(/^\+/, "").split("-").map(Number)
  if (Number(precision) === 9) return end ? year - 1 : year
  if (end) return month >= 9 ? year : year - 1
  return month >= 6 ? year : year - 1
}

// One club's file → Map(player → { seasons: Set, undated }). An open stint runs to the player's next club stint, or for
// OPEN_STINT_SEASONS seasons when there is none.
export function clubSeasons(file, club) {
  const byPlayer = new Map()
  const seen = new Set()
  for (const row of file.stints) {
    const stint = {
      team: value(row, "team"),
      tm: value(row, "teamTm"),
      start: value(row, "start"),
      sp: value(row, "sp"),
      end: value(row, "end"),
      ep: value(row, "ep"),
    }
    const key = `${value(row, "tm")} ${stint.team} ${stint.start} ${stint.end}`
    if (seen.has(key)) continue
    seen.add(key)
    const player = Number(value(row, "tm"))
    byPlayer.set(player, [...(byPlayer.get(player) ?? []), stint])
  }
  const result = new Map()
  for (const [player, stints] of byPlayer) {
    const entry = { seasons: new Set(), undated: false }
    for (const stint of stints.filter((item) => item.tm === String(club))) {
      const first = dateSeason(stint.start, stint.sp, false)
      let last = dateSeason(stint.end, stint.ep, true)
      if (first === null && last === null) {
        entry.undated = true
        continue
      }
      if (stint.start && !stint.end) {
        const next = stints
          .filter((item) => item.team !== stint.team && item.start && item.start > stint.start)
          .sort((a, b) => (a.start < b.start ? -1 : 1))[0]
        last = next ? dateSeason(next.start, next.sp, true) : Math.min(CURRENT_SEASON, (first ?? CURRENT_SEASON) + OPEN_STINT_SEASONS - 1)
      }
      const from = first ?? last
      const to = Math.min(last ?? first, CURRENT_SEASON)
      for (let season = Math.min(from, to); season <= Math.max(from, to); season += 1) entry.seasons.add(season)
    }
    if (entry.seasons.size || entry.undated) result.set(player, entry)
  }
  return result
}

export function wikidataPlayers(file) {
  return new Map(file.players.map((row) => [Number(value(row, "tm")), { name: value(row, "name") ?? "", nat: value(row, "nat") ? [value(row, "nat")] : [] }]))
}

export const wikidataFile = (cache, club) => path.join(cache, `${club}.json`)

if (import.meta.url === `file://${process.argv[1]}`) {
  const cache = path.resolve(process.env.WIKIDATA_CACHE ?? "pipeline/.cache/wikidata-europe")
  const refresh = process.argv.includes("--refresh")
  const clubs = Object.keys(JSON.parse(await fs.readFile(path.resolve("data/europe/clubs.json"), "utf8")))
  await fs.mkdir(cache, { recursive: true })
  for (const club of clubs) {
    const file = wikidataFile(cache, club)
    if (!refresh && (await fs.access(file).then(() => true, () => false))) continue
    const stints = await query(stintsQuery(club))
    await sleep(2000)
    const players = await query(playersQuery(club))
    await sleep(2000)
    await fs.writeFile(file, JSON.stringify({ stints, players }))
    console.log(`[wikidata] ${club}: ${stints.length} stints, ${players.length} players`)
  }
  console.log("[wikidata] done")
}
