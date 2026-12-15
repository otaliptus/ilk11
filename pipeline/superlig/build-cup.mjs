#!/usr/bin/env node
// Keep Cup appearances out of stints.json. Only club membership uses these records.
import fs from "node:fs/promises"
import path from "node:path"
import { pathToFileURL } from "node:url"
import * as cheerio from "cheerio"
import { parseClub } from "./build.mjs"
import { clubSeasons, cupSeasons, refreshSeason } from "./cup-seasons.mjs"

export function cupAppearances(html, season, club) {
  const $ = cheerio.load(html)
  const url = $('meta[property="og:url"]').attr("content") ?? ""
  const column = $("table.items thead th").eq(5).find("[title]").first().attr("title")
  const source = `/verein/${club}/reldata/TRP&${season}/plus/1`
  if (!decodeURIComponent(url).endsWith(source)) throw new Error(`Unexpected Turkish Cup table for ${club} in ${season}`)
  const selected = $("option:selected").first().val() === `TRP&${season}`
  // Some recorded ties have no lineup (e.g. Adanaspor in 2005/06). Never infer a player from the result.
  if (selected && !$("table.items").length && $("span.empty").text().trim() === "No information") return []
  if (column !== "Appearances") throw new Error(`Unexpected Turkish Cup table for ${club} in ${season}`)
  const squad = parseClub(html)
  if (!squad.length) throw new Error(`Empty roster for ${club} in ${season}`)
  const players = squad.filter((player) => player.apps > 0)
  // Teams yet to enter the Cup can have an unselected competition and an unused squad.
  if (players.length && !selected) {
    throw new Error(`Wrong competition for ${club} in ${season}`)
  }
  if (players.some((p) => !p.name || Number(p.id) <= 0 || p.subsOn > p.apps) ||
      new Set(players.map((p) => p.id)).size !== players.length) {
    throw new Error(`Invalid or duplicate player for ${club} in ${season}`)
  }
  return players
}

// The federation has lineups for some incomplete club tables. A match can appear
// in both sources, so use the higher verified count for that player, club and season.
export function addCupLineups(rows, lineups) {
  const key = (player, season, club) => `${player}:${season}:${club}`
  const index = new Map(rows.map((row) => [key(...row), row]))
  const seen = new Set()
  for (const [player, season, club, tffPlayer, matches] of lineups) {
    const id = key(player, season, club)
    if (seen.has(id) || !matches.length || new Set(matches).size !== matches.length ||
        ![player, season, club, tffPlayer, ...matches].every((n) => Number.isSafeInteger(n) && n > 0)) {
      throw new Error(`Invalid or duplicate TFF record: ${id}`)
    }
    seen.add(id)
    const row = index.get(id)
    if (row) row[3] = Math.max(row[3], matches.length)
    else rows.push([player, season, club, matches.length])
  }
}

async function build() {
  const cache = path.resolve("pipeline/.cache/cup")
  const dir = path.resolve("data/superlig")
  const read = async (name) => JSON.parse(await fs.readFile(path.join(dir, name + ".json"), "utf8"))
  const tables = await read("tables")
  const leaguePlayers = await read("players")
  const refresh = refreshSeason(tables)
  const previous = refresh ? await read("cup") : null
  const rows = previous ? previous.rows.filter(([, season]) => season !== refresh) : []
  const players = previous ? { ...previous.players } : {}
  const empty = []
  const incomplete = []
  for (const [club, latest] of clubSeasons(tables)) {
    const html = await fs.readFile(path.join(cache, `${latest}-${club}.html`), "utf8")
    const seasons = cupSeasons(html, refresh ?? tables[0].season, tables.at(-1).season)
    if (refresh === null && !seasons.length) throw new Error(`No Cup seasons for ${club}`)
    for (const season of seasons) {
      const file = path.join(cache, `${season}-${club}.html`)
      const squad = cupAppearances(await fs.readFile(file, "utf8"), season, club)
      if (!squad.length) empty.push(`${season}-${club}`)
      const starts = squad.reduce((n, p) => n + p.apps - p.subsOn, 0)
      if (starts % 11) incomplete.push(`${season}-${club} (${starts} starts)`)
      for (const { id, apps, name, nat, position } of squad) {
        rows.push([Number(id), season, Number(club), apps])
        if (!leaguePlayers[id]) players[id] = { name, nat, pos: position }
      }
    }
  }
  const verified = await read("cup-tff")
  const lineups = verified.rows.filter(([, season]) => !refresh || season === refresh)
  addCupLineups(rows, lineups)
  for (const [id] of lineups) {
    if (!leaguePlayers[id] && !players[id]) {
      if (!verified.players[id]?.name) throw new Error(`Unknown TFF player: ${id}`)
      players[id] = verified.players[id]
    }
  }
  rows.sort((a, b) => a[1] - b[1] || a[2] - b[2] || a[0] - b[0])
  console.log(`[cup] ${rows.length} player-club-seasons, ${Object.keys(players).length} extra players`)
  const filled = new Set(lineups.map(([, season, club]) => `${season}-${club}`))
  const missing = empty.filter((key) => !filled.has(key))
  if (missing.length) console.log("[cup] No recorded appearances:", missing.join(", "))
  if (incomplete.length) console.warn("[cup] Incomplete starts in club tables:", incomplete.join(", "))

  if (previous) {
    const current = new Set(rows.filter(([, season]) => season === refresh).map(([id, , club]) => `${id}:${club}`))
    if (previous.rows.some(([id, season, club]) => season === refresh && !current.has(`${id}:${club}`))) {
      throw new Error("Cup refresh lost existing player-club appearances")
    }
    for (const id of Object.keys(players)) if (leaguePlayers[id]) delete players[id]
  }
  // Keep a row per line like stints.json so that refreshing one season produces a readable diff.
  const entries = Object.entries(players).map(([id, p]) => `"${id}":${JSON.stringify(p)}`)
  await fs.writeFile(
    path.join(dir, "cup.json"),
    `{"fields":["player","season","club","apps"],"rows":[\n${rows.map((row) => JSON.stringify(row)).join(",\n")}\n],"players":{\n${entries.join(",\n")}\n}}\n`
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await build()
