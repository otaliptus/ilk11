// Reads the transfermarkt-datasets export (CC0, Transfermarkt ids), used for club seasons without a cached page.
// Download: https://pub-e682421888d945d684bcae8890b0ec20.r2.dev/data/transfermarkt-datasets.zip,
// unzipped into pipeline/.cache/transfermarkt-datasets (appearances, games, players .csv.gz).
import fs from "node:fs"
import path from "node:path"
import readline from "node:readline"
import { createGunzip } from "node:zlib"

// One CSV line into fields; fields may be quoted with "" for a quote.
export function csvFields(line) {
  const fields = []
  let field = ""
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const char = line[i]
    if (quoted) {
      if (char === '"' && line[i + 1] === '"') {
        field += '"'
        i++
      } else if (char === '"') quoted = false
      else field += char
    } else if (char === '"') quoted = true
    else if (char === ",") {
      fields.push(field)
      field = ""
    } else field += char
  }
  fields.push(field)
  return fields
}

async function* rows(file) {
  const lines = readline.createInterface({ input: fs.createReadStream(file).pipe(createGunzip()), crlfDelay: Infinity })
  let header = null
  for await (const line of lines) {
    if (!line) continue
    const fields = csvFields(line)
    if (!header) header = fields
    else yield Object.fromEntries(header.map((name, index) => [name, fields[index] ?? ""]))
  }
}

// Every player in the export: id → { name, dob ("yyyy-mm-dd" or ""), nat, pos }.
export async function readPlayers(dir) {
  const players = new Map()
  for await (const player of rows(path.join(dir, "players.csv.gz"))) {
    players.set(Number(player.player_id), {
      name: player.name.replace(/\s+/g, " ").trim(),
      dob: player.date_of_birth.slice(0, 10),
      nat: player.country_of_citizenship ? [player.country_of_citizenship] : [],
      pos: player.sub_position || player.position,
    })
  }
  return players
}

// For the given clubs: appearances per player, season and club; club seasons with domestic league games
// (the league is in the export, so the season is complete); and player name, nationality and position.
export async function readDataset(dir, clubs) {
  const games = new Map()
  for await (const game of rows(path.join(dir, "games.csv.gz"))) {
    if (!clubs.has(Number(game.home_club_id)) && !clubs.has(Number(game.away_club_id))) continue
    games.set(game.game_id, { season: Number(game.season), league: game.competition_type === "domestic_league" })
  }
  const apps = new Map()
  const league = new Set()
  const players = new Set()
  for await (const row of rows(path.join(dir, "appearances.csv.gz"))) {
    const club = Number(row.player_club_id)
    const game = games.get(row.game_id)
    if (!game || !clubs.has(club) || !(Number(row.minutes_played) > 0)) continue
    const key = `${row.player_id} ${game.season} ${club}`
    apps.set(key, (apps.get(key) ?? 0) + 1)
    if (game.league) league.add(`${club} ${game.season}`)
    players.add(Number(row.player_id))
  }
  const info = new Map()
  for await (const player of rows(path.join(dir, "players.csv.gz"))) {
    const id = Number(player.player_id)
    if (!players.has(id)) continue
    info.set(id, {
      name: player.name.replace(/\s+/g, " ").trim(),
      nat: player.country_of_citizenship ? [player.country_of_citizenship] : [],
      pos: player.sub_position || player.position,
    })
  }
  return { apps, league, players: info }
}
