// FootballSquads (footballsquads.co.uk) squad lists: fetch, cache and parse. Non-commercial use with credit
// (https://www.footballsquads.co.uk/tou.htm); the Düello rules credit the site in Avrupa mode.
// Pages are cached gzipped in pipeline/.cache/footballsquads under their site path.
import fs from "node:fs/promises"
import path from "node:path"
import { setTimeout as sleep } from "node:timers/promises"
import { gunzipSync, gzipSync } from "node:zlib"
import * as cheerio from "cheerio"
import { fold } from "./match.mjs"
import { pageFile } from "./parse.mjs"

export const FS_BASE = "https://www.footballsquads.co.uk/"
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"

export const fsFile = (cache, page) => path.join(cache, `${page}.gz`)
const missingFile = (cache, page) => path.join(cache, `${page}.404`)

export async function readFs(cache, page) {
  try {
    return gunzipSync(await fs.readFile(fsFile(cache, page))).toString("utf8")
  } catch {
    return null
  }
}

const exists = (file) => fs.access(file).then(() => true, () => false)
const text = (node) => node.text().replace(/\s+/g, " ").trim()

// Season from a page path: "spain/2005-2006/..." is 2005/06 (2005). A calendar-year season "norway/2019/..." is
// counted as 2018/19 (2018), like Transfermarkt; the 2011-2012 Russian season is 2011.
export function pageSeason(page) {
  const split = page.match(/\/((?:19|20)\d\d)-(?:19|20)\d\d\//)
  if (split) return Number(split[1])
  const calendar = page.match(/\/((?:19|20)\d\d)\//)
  return calendar ? Number(calendar[1]) - 1 : null
}

// archive.htm → [{ country, league, page, season }].
export function parseArchive(html) {
  const $ = cheerio.load(html)
  const leagues = []
  let country = null
  $("table.squads tr").each((_, tr) => {
    const cells = $(tr).children("td")
    const bold = text($(cells[1]).find("b"))
    if (bold) {
      country = bold
      return
    }
    const league = text($(cells[1]))
    $(cells[2])
      .find("a[href]")
      .each((__, a) => {
        const page = $(a).attr("href")
        const season = pageSeason(page)
        if (country && league && season !== null) leagues.push({ country, league, page, season })
      })
  })
  return leagues
}

// A league page → its clubs [{ name, page }], page paths from the site root.
export function parseLeague(html, page) {
  const $ = cheerio.load(html)
  const clubs = []
  $("#main h5 a[href]").each((_, a) => {
    const href = $(a).attr("href")
    if (!href || /^(https?:|mailto:|#)/.test(href)) return
    clubs.push({ name: text($(a)), page: new URL(href, new URL(page, FS_BASE)).pathname.slice(1) })
  })
  return clubs
}

// "dd-mm-yy" → "yyyy-mm-dd"; the century is the one that makes the player at least 14 in the season.
export function parseDob(value, season) {
  const match = value.match(/^(\d{1,2})[-./](\d{1,2})[-./](\d{2}|\d{4})$/)
  if (!match) return null
  const [, day, month, year] = match
  let full = Number(year)
  if (year.length === 2) full = 2000 + full <= season - 14 ? 2000 + full : 1900 + full
  if (Number(month) < 1 || Number(month) > 12 || Number(day) < 1 || Number(day) > 31) return null
  return `${full}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`
}

// A squad page → { squad, left }: players in the squad table, and players under "Players no longer at this club"
// (left during the season; "Re-Registered" rows repeat a player under a new number and are dropped).
// Each player: { name, pos, dob, club } where club is the previous club (squad) or new club (left).
export function parseSquadPage(html, season) {
  const $ = cheerio.load(html)
  const squad = []
  const left = []
  let columns = null
  let section = "squad"
  $("#main table tr").each((_, tr) => {
    const cells = $(tr).children("td, th")
    const values = cells.map((__, cell) => text($(cell))).get()
    if (cells.length === 1) {
      const heading = values[0].toLowerCase()
      if (heading.includes("no longer")) section = "left"
      else if (heading) section = "other"
      return
    }
    if (values.includes("Name") && values.some((value) => /date of birth/i.test(value))) {
      columns = {
        name: values.indexOf("Name"),
        pos: values.indexOf("Pos"),
        dob: values.findIndex((value) => /date of birth/i.test(value)),
        club: values.findIndex((value) => /(previous|new) club/i.test(value)),
      }
      return
    }
    if (!columns) return
    const name = values[columns.name] ?? ""
    if (!/\p{L}/u.test(name)) return
    const club = columns.club >= 0 ? (values[columns.club] ?? "") : ""
    const player = { name, pos: values[columns.pos] ?? "", dob: parseDob(values[columns.dob] ?? "", season), club }
    if (section === "squad") squad.push(player)
    else if (section === "left" && !/re-?registered/i.test(club)) left.push(player)
  })
  return { squad, left }
}

// One cached page, fetched sequentially 4-6 s after the previous request. A 404 is cached as missing (null).
// 403, 429 and 5xx: wait 30 minutes and retry, three times; then throw, so the run stops.
export async function getFs(cache, page, log = console.error) {
  const cached = await readFs(cache, page)
  if (cached !== null) return cached
  if (await exists(missingFile(cache, page))) return null
  const url = new URL(page, FS_BASE).href
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    await sleep(4000 + Math.random() * 2000)
    let status = 0
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": UA, "Accept-Language": "en-GB,en;q=0.9" },
        signal: AbortSignal.timeout(30_000),
      })
      status = res.status
      const body = await res.text()
      if (res.ok && body.includes("</html>")) {
        await fs.mkdir(path.dirname(fsFile(cache, page)), { recursive: true })
        await fs.writeFile(fsFile(cache, page), gzipSync(body))
        return body
      }
      if (status === 404) {
        await fs.mkdir(path.dirname(missingFile(cache, page)), { recursive: true })
        await fs.writeFile(missingFile(cache, page), "")
        log(`[footballsquads] 404 ${url}`)
        return null
      }
      log(`[footballsquads] ${status} ${url} (attempt ${attempt})`)
    } catch (error) {
      log(`[footballsquads] ${error.message} ${url} (attempt ${attempt})`)
    }
    if (attempt < 4) await sleep(status === 403 || status === 429 || status >= 500 ? 1_800_000 : attempt * 30_000)
  }
  throw new Error(`failed: ${url}`)
}

// The club's squad that season: the squad table and the players who left during it, but not those loaned out.
export const seasonSquad = ({ squad, left }) => [...squad, ...left.filter((player) => !/\(on loan\)/i.test(player.club))]

export const FS_CACHE =path.resolve(process.env.FOOTBALLSQUADS_CACHE ?? "pipeline/.cache/footballsquads")
export const FS_MAPPING = path.resolve(process.env.FOOTBALLSQUADS_MAPPING ?? "data/europe/footballsquads.json")

// Parsed squad pages of data/europe/footballsquads.json that are cached: [{ club, season, page, squad, left }].
export async function readSquads(cache = FS_CACHE, mappingFile = FS_MAPPING) {
  const mapping = JSON.parse(await fs.readFile(mappingFile, "utf8").catch(() => "{}"))
  const squads = []
  for (const [club, seasons] of Object.entries(mapping)) {
    for (const [season, page] of Object.entries(seasons)) {
      const html = await readFs(cache, page)
      if (html !== null) squads.push({ club: Number(club), season: Number(season), page, ...parseSquadPage(html, Number(season)) })
    }
  }
  return squads
}

// Our clubs on FootballSquads: the archive's country and the names its league pages use for the club.
// Not on the site before 2018/19: Red Star, Partizan, FCSB, APOEL, Ludogorets, BATE, Qarabağ, both Maccabis, Dinamo Zagreb.
export const FS_CLUBS = {
  11: ["England", "Arsenal"],
  29: ["England", "Everton"],
  31: ["England", "Liverpool"],
  148: ["England", "Tottenham Hotspur"],
  281: ["England", "Manchester City"],
  405: ["England", "Aston Villa"],
  631: ["England", "Chelsea"],
  762: ["England", "Newcastle United"],
  985: ["England", "Manchester United"],
  13: ["Spain", "Atlético Madrid"],
  131: ["Spain", "Barcelona"],
  150: ["Spain", "Betis", "Real Betis"],
  368: ["Spain", "Sevilla"],
  418: ["Spain", "Real Madrid"],
  621: ["Spain", "Athletic Bilbao"],
  681: ["Spain", "Real Sociedad"],
  897: ["Spain", "Deportivo La Coruña"],
  940: ["Spain", "Celta Vigo"],
  1049: ["Spain", "Valencia"],
  1050: ["Spain", "Villarreal"],
  5: ["Italy", "Milan"],
  12: ["Italy", "Roma"],
  46: ["Italy", "Internazionale"],
  130: ["Italy", "Parma"],
  398: ["Italy", "Lazio"],
  410: ["Italy", "Udinese"],
  430: ["Italy", "Fiorentina"],
  506: ["Italy", "Juventus"],
  800: ["Italy", "Atalanta"],
  6195: ["Italy", "Napoli"],
  15: ["Germany", "Bayer Leverkusen"],
  16: ["Germany", "Borussia Dortmund"],
  18: ["Germany", "Borussia Mönchengladbach"],
  24: ["Germany", "Eintracht Frankfurt"],
  27: ["Germany", "Bayern Munich"],
  33: ["Germany", "Schalke 04", "FC Schalke 04"],
  41: ["Germany", "Hamburg", "Hamburger SV"],
  79: ["Germany", "VfB Stuttgart"],
  82: ["Germany", "VfL Wolfsburg"],
  86: ["Germany", "Werder Bremen"],
  23826: ["Germany", "RB Leipzig"],
  40: ["France", "Bordeaux"],
  162: ["France", "Monaco"],
  244: ["France", "Marseille"],
  273: ["France", "Rennes"],
  583: ["France", "Paris Saint-Germain"],
  826: ["France", "Lens"],
  1041: ["France", "Lyon"],
  1082: ["France", "Lille"],
  234: ["Netherlands", "Feyenoord"],
  317: ["Netherlands", "FC Twente"],
  383: ["Netherlands", "PSV Eindhoven"],
  610: ["Netherlands", "Ajax"],
  1090: ["Netherlands", "AZ Alkmaar"],
  124: ["Scotland", "Rangers"],
  371: ["Scotland", "Celtic"],
  294: ["Portugal", "Benfica"],
  336: ["Portugal", "Sporting CP"],
  720: ["Portugal", "FC Porto"],
  1075: ["Portugal", "Sporting Braga"],
  58: ["Belgium", "Anderlecht"],
  1184: ["Belgium", "KRC Genk"],
  2282: ["Belgium", "Club Brugge"],
  3057: ["Belgium", "Standard Liège"],
  36: ["Turkey", "Fenerbahçe"],
  114: ["Turkey", "Beşiktaş"],
  141: ["Turkey", "Galatasaray"],
  449: ["Turkey", "Trabzonspor"],
  6890: ["Turkey", "İstanbul Başakşehir", "İstanbul Büyükşehir Belediyespor"],
  265: ["Greece", "Panathinaikos"],
  683: ["Greece", "Olympiakos"],
  1091: ["Greece", "PAOK"],
  2441: ["Greece", "AEK"],
  409: ["Austria", "Red Bull Salzburg", "Austria Salzburg"],
  26: ["Switzerland", "Basel"],
  452: ["Switzerland", "Young Boys"],
  190: ["Denmark", "FC København"],
  62: ["Czechia", "Slavia Prague"],
  197: ["Czechia", "Sparta Prague"],
  941: ["Czechia", "Viktoria Plzeň"],
  255: ["Poland", "Legia Warszawa"],
  232: ["Russia", "Spartak Moscow"],
  932: ["Russia", "Lokomotiv Moscow"],
  964: ["Russia", "Zenit St. Petersburg"],
  2410: ["Russia", "CSKA Moscow"],
  279: ["Hungary", "Ferencváros"],
  195: ["Norway", "Rosenborg"],
  496: ["Sweden", "Malmö FF"],
  338: ["Ukraine", "Dynamo Kyiv", "Dynamo Kiev"],
  660: ["Ukraine", "Shakhtar Donetsk"],
}

// Clubs whose 2018/19 and 2019/20 pages are fetched to measure FootballSquads against Transfermarkt pages.
export const FS_SAMPLE = [131, 985, 506, 27, 583, 610, 720, 371, 58, 141, 683, 660, 964, 195, 496, 62]

// Maps our clubs to squad pages for the seasons 1992/93-2017/18 without a Transfermarkt page (and the sample seasons),
// writes data/europe/footballsquads.json, then fetches the squad pages. A club missing from a top-flight page is
// looked up in the next division. With --map, only the league pages are fetched; with --sample, only sample squads.
async function main() {
  const archive = parseArchive(await getFs(FS_CACHE, "archive.htm"))
  const tmCache = path.resolve(process.env.TM_EUROPE_CACHE ?? "pipeline/.cache/tm-europe")
  const wanted = new Map()
  for (const club of Object.keys(FS_CLUBS)) {
    const seasons = new Set()
    for (let season = 1992; season <= 2017; season += 1) if (!(await exists(pageFile(tmCache, club, season)))) seasons.add(season)
    if (FS_SAMPLE.includes(Number(club))) for (const season of [2018, 2019]) seasons.add(season)
    wanted.set(club, seasons)
  }
  const mapping = {}
  for (const country of new Set(Object.values(FS_CLUBS).map(([name]) => name))) {
    const divisions = new Map()
    for (const entry of archive.filter((item) => item.country === country)) {
      divisions.set(entry.league, divisions.get(entry.league) ?? new Map())
      divisions.get(entry.league).set(entry.season, entry.page)
    }
    const seasons = new Set([...divisions.values()].flatMap((pages) => [...pages.keys()]))
    for (const season of [...seasons].sort((a, b) => b - a)) {
      let need = Object.keys(FS_CLUBS).filter((club) => FS_CLUBS[club][0] === country && wanted.get(club).has(season))
      for (const pages of divisions.values()) {
        if (!need.length || !pages.has(season)) continue
        const html = await getFs(FS_CACHE, pages.get(season))
        const clubs = html ? parseLeague(html, pages.get(season)) : []
        need = need.filter((club) => {
          const hit = clubs.find((item) => FS_CLUBS[club].slice(1).some((name) => fold(name) === fold(item.name)))
          if (hit) (mapping[club] ??= {})[season] = hit.page
          return !hit
        })
      }
    }
  }
  const lines = Object.keys(mapping)
    .sort((a, b) => a - b)
    .map((club) => `${JSON.stringify(club)}: ${JSON.stringify(Object.fromEntries(Object.entries(mapping[club]).sort()))}`)
  await fs.writeFile(FS_MAPPING, `{\n${lines.join(",\n")}\n}\n`)
  const pages = Object.entries(mapping).flatMap(([club, seasons]) => Object.entries(seasons).map(([season, page]) => ({ club, season: Number(season), page })))
  console.log(`[footballsquads] ${pages.length} squad pages mapped`)
  if (process.argv.includes("--map")) return
  const sample = (item) => FS_SAMPLE.includes(Number(item.club)) && item.season >= 2018
  const order = [...pages.filter(sample), ...(process.argv.includes("--sample") ? [] : pages.filter((item) => !sample(item)).sort((a, b) => b.season - a.season))]
  let done = 0
  for (const { page } of order) {
    await getFs(FS_CACHE, page)
    done += 1
    if (done % 50 === 0) console.log(`[footballsquads] ${done}/${order.length}`)
  }
  console.log(`[footballsquads] done, ${order.length} squad pages`)
}

if (import.meta.url === `file://${process.argv[1]}`) await main()
