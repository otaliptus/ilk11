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

// Players with a Transfermarkt id: day-precision dates of birth, English label and aliases, a citizenship.
// By Transfermarkt ids, or everyone born on the given dates ("yyyy-mm-dd").
const birthsQuery = (values) => `SELECT ?tm ?dob (SAMPLE(?label) AS ?name) (GROUP_CONCAT(DISTINCT ?alt; separator="|") AS ?alts) (SAMPLE(?natLabel) AS ?nat) WHERE {
  ${values}
  ?p wdt:P2446 ?tm .
  OPTIONAL { ?p p:P569/psv:P569 ?bv . ?bv wikibase:timeValue ?dob ; wikibase:timePrecision 11 }
  OPTIONAL { ?p rdfs:label ?label FILTER(LANG(?label) = "en") }
  OPTIONAL { ?p skos:altLabel ?alt FILTER(LANG(?alt) = "en") }
  OPTIONAL { ?p wdt:P27 ?country . ?country rdfs:label ?natLabel FILTER(LANG(?natLabel) = "en") }
} GROUP BY ?tm ?dob`
const byIds = (ids) => birthsQuery(`VALUES ?tm { ${ids.map((id) => `"${id}"`).join(" ")} }`)
const byDates = (dates) =>
  birthsQuery(`VALUES ?born { ${dates.map((date) => `"${date}T00:00:00Z"^^xsd:dateTime`).join(" ")} }\n  ?p wdt:P569 ?born .`)

// Births cache: { ids: { tm: { dob: [], name, alts: [], nat } }, dates: { date: [tm] } }; ids Wikidata lacks get dob [].
export async function readBirths(file) {
  return JSON.parse(await fs.readFile(file, "utf8").catch(() => '{"ids":{},"dates":{}}'))
}

function addBirths(births, rows) {
  for (const row of rows) {
    const tm = value(row, "tm")
    if (!/^\d+$/.test(tm)) continue
    const entry = (births.ids[tm] ??= { dob: [], name: "", alts: [], nat: "" })
    const dob = value(row, "dob")?.slice(0, 10)
    if (dob && !entry.dob.includes(dob)) entry.dob.push(dob)
    entry.name ||= value(row, "name") ?? ""
    entry.nat ||= value(row, "nat") ?? ""
    for (const alt of (value(row, "alts") ?? "").split("|")) if (alt && !entry.alts.includes(alt)) entry.alts.push(alt)
  }
}

// Fetches the ids and dates not in the cache, 300 a query, 2 s apart; the cache is saved after each query.
export async function fetchBirths(file, ids, dates) {
  const births = await readBirths(file)
  const todoIds = [...new Set(ids.map(String))].filter((id) => !births.ids[id])
  const todoDates = [...new Set(dates)].filter((date) => !births.dates[date]).sort()
  for (let i = 0; i < todoIds.length; i += 300) {
    const chunk = todoIds.slice(i, i + 300)
    addBirths(births, await query(byIds(chunk)))
    for (const id of chunk) births.ids[id] ??= { dob: [], name: "", alts: [], nat: "" }
    await fs.writeFile(file, JSON.stringify(births))
    console.log(`[wikidata] births by id ${Math.min(i + 300, todoIds.length)}/${todoIds.length}`)
    await sleep(2000)
  }
  for (let i = 0; i < todoDates.length; i += 300) {
    const chunk = todoDates.slice(i, i + 300)
    const rows = await query(byDates(chunk))
    addBirths(births, rows)
    for (const date of chunk) births.dates[date] = []
    for (const row of rows) {
      const dob = value(row, "dob")?.slice(0, 10)
      if (births.dates[dob] && !births.dates[dob].includes(value(row, "tm"))) births.dates[dob].push(value(row, "tm"))
    }
    await fs.writeFile(file, JSON.stringify(births))
    console.log(`[wikidata] births by date ${Math.min(i + 300, todoDates.length)}/${todoDates.length}`)
    await sleep(2000)
  }
  return births
}

async function query(sparql) {
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      const res = await fetch(ENDPOINT, {
        method: "POST",
        body: new URLSearchParams({ query: sparql }),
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

export const BIRTHS = path.resolve(process.env.WIKIDATA_BIRTHS ?? "pipeline/.cache/wikidata-births/births.json")

if (import.meta.url === `file://${process.argv[1]}`) {
  const cache = path.resolve(process.env.WIKIDATA_CACHE ?? "pipeline/.cache/wikidata-europe")
  const refresh = process.argv.includes("--refresh")
  const clubs = Object.keys(JSON.parse(await fs.readFile(path.resolve("data/europe/clubs.json"), "utf8")))
  await fs.mkdir(cache, { recursive: true })
  if (process.argv.includes("--births")) {
    // Births of known players the dataset has no date for; then of everyone born on the date of a FootballSquads
    // player no known player matches (same date and a shared name token).
    const { readPlayers } = await import("./dataset.mjs")
    const { readSquads } = await import("./footballsquads.mjs")
    const { candidates, shared } = await import("./match.mjs")
    const dataset = await readPlayers(path.resolve(process.env.TM_DATASET ?? "pipeline/.cache/transfermarkt-datasets"))
    const ids = new Set(Object.keys(JSON.parse(await fs.readFile(path.resolve("data/europe/players.json"), "utf8"))))
    for (const club of clubs) {
      const file = JSON.parse(await fs.readFile(wikidataFile(cache, club), "utf8"))
      for (const row of file.stints) ids.add(value(row, "tm"))
    }
    await fs.mkdir(path.dirname(BIRTHS), { recursive: true })
    const births = await fetchBirths(BIRTHS, [...ids].filter((id) => /^\d+$/.test(id) && !dataset.get(Number(id))?.dob), [])
    const byDob = new Map()
    for (const person of candidates(dataset, births).values()) for (const dob of person.dob) byDob.set(dob, [...(byDob.get(dob) ?? []), person])
    const rows = (await readSquads()).flatMap(({ squad, left }) => [...squad, ...left]).filter((player) => player.dob)
    const unknown = rows.filter((player) => !(byDob.get(player.dob) ?? []).some((person) => person.names.some((name) => shared(player.name, name))))
    await fetchBirths(BIRTHS, [], unknown.map((player) => player.dob))
    console.log(`[wikidata] births done, ${unknown.length} of ${rows.length} FootballSquads players looked up by date`)
    process.exit(0)
  }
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
