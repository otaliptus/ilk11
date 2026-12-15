// Düello Avrupa: 100 European clubs from data/europe (Transfermarkt, all official competitions, 1992/93 on).
import fs from "node:fs"
import path from "node:path"
import type { DuelloClubRow, DuelloData } from "@/lib/games/duello"
import { foldName, searchKey } from "@/lib/games/normalize"
import type { PlayerIndexRow } from "@/lib/games/types"
import { type Rosters, seasonLabel } from "./dataset"
import { countryLabel, positionLabel } from "./labels"

export type EuropeClub = { name: string; tm: string; aliases: string[] }
export type EuropePlayer = { name: string; nat: string[]; pos: string }
export type Europe = {
  clubs: Record<string, EuropeClub>
  players: Record<string, EuropePlayer>
  // [player, season, club, apps]; season null: a Wikidata stint without dates, apps null: count unknown.
  stints: [number, number | null, number, number | null][]
}

// Players with a season at one of the clubs from 1992/93 on, with every season counted.
export const AVRUPA_FROM = 1992

const DIR = path.resolve(__dirname, "../../data/europe")

export function loadEurope(dir = DIR): Europe {
  const read = <T>(file: string) => JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")) as T
  return {
    clubs: read<Europe["clubs"]>("clubs.json"),
    players: read<Europe["players"]>("players.json"),
    stints: read<{ rows: Europe["stints"] }>("stints.json").rows,
  }
}

// Both sources use Transfermarkt IDs. League and Turkish Cup appearances together are a lower bound for all competitions.
// Fill missing club-seasons before applying the Avrupa eligibility window, including earlier spells.
export function withSuperligAppearances(europe: Europe, league: Rosters): Europe {
  const players = { ...europe.players }
  const stints = [...europe.stints]
  const slots = new Map<string, number>()
  stints.forEach(([player, season, club], index) => {
    if (season !== null && league.clubs.has(club)) slots.set(`${player}:${season}:${club}`, index)
  })
  for (const { player, season, club, apps } of league.stints) {
    if (!europe.clubs[club] || apps < 1) continue
    const key = `${player}:${season}:${club}`
    const index = slots.get(key)
    if (index === undefined) {
      slots.set(key, stints.length)
      stints.push([player, season, club, apps])
    } else if ((stints[index][3] ?? 0) < apps) {
      stints[index] = [player, season, club, apps]
    }
    const info = league.players.get(player)
    if (info) players[player] ??= info
  }
  return { clubs: europe.clubs, players, stints }
}

function pool(europe: Europe) {
  const clubs = new Set(Object.keys(europe.clubs).map(Number))
  const stints = europe.stints.filter(([, , club, apps]) => clubs.has(club) && apps !== 0)
  const players = new Set(stints.filter(([, season]) => season !== null && season >= AVRUPA_FROM).map(([player]) => player))
  return stints.filter(([player]) => players.has(player))
}

// club → [[player, apps]], like duello.json.
export function avrupaDuello(europe: Europe): DuelloData {
  const apps = new Map<number, Map<number, number>>()
  for (const [player, , club, count] of pool(europe)) {
    const players = apps.get(club) ?? new Map<number, number>()
    players.set(player, (players.get(player) ?? 0) + (count ?? 0))
    apps.set(club, players)
  }
  const data: DuelloData = { clubs: {} }
  for (const id of Object.keys(europe.clubs)) {
    const players = apps.get(Number(id))
    if (players) data.clubs[id] = [...players].sort((a, b) => b[1] - a[1] || a[0] - b[0])
  }
  return data
}

// Search rows [id, name, hint]. `names` gives the Süper Lig spelling for players in data/superlig.
// Duplicate names get a hint with nationality, position and seasons; it names no club, so it gives no answer away.
export function avrupaPlayers(europe: Europe, names: Map<number, string>): PlayerIndexRow[] {
  const seasons = new Map<number, number[]>()
  for (const [player, season] of pool(europe)) {
    if (season === null) continue
    const span = seasons.get(player) ?? [season, season]
    seasons.set(player, [Math.min(span[0], season), Math.max(span[1], season)])
  }
  const rows = [...seasons].map(([id, [first, last]]) => {
    const player = europe.players[id]
    const span = first === last ? seasonLabel(first) : `${first}-${last + 1}`
    const hint = [countryLabel(player?.nat[0] ?? ""), positionLabel(player?.pos ?? ""), span].filter(Boolean).join(" · ")
    return { id, name: names.get(id) ?? player?.name ?? String(id), hint }
  })
  const counts = new Map<string, number>()
  for (const row of rows) counts.set(row.name, (counts.get(row.name) ?? 0) + 1)
  return rows
    .map(({ id, name, hint }): PlayerIndexRow => [id, name, (counts.get(name) ?? 0) > 1 ? hint : ""])
    .sort((a, b) => a[1].localeCompare(b[1], "tr") || a[0] - b[0])
}

// Per-club shards: club id → [[player id, apps, display name]], sorted by apps desc then id asc.
export function avrupaDuelloShards(europe: Europe, names: Map<number, string>): Record<string, DuelloClubRow[]> {
  const data = avrupaDuello(europe)
  const shards: Record<string, DuelloClubRow[]> = {}
  for (const [clubId, rows] of Object.entries(data.clubs)) {
    shards[clubId] = rows.map(([id, apps]) => [id, apps, names.get(id) ?? europe.players[id]?.name ?? String(id)])
  }
  return shards
}

// Prefix-sharded player search rows: lowercase folded word-initial letter → compact Turkish-sorted rows.
// Trailing empty hint strings are omitted to keep every shard well under 250 kB.
export function avrupaPlayerShards(rows: PlayerIndexRow[]): Record<string, PlayerIndexRow[]> {
  const shards: Record<string, PlayerIndexRow[]> = {}
  for (const [id, name, hint, alias] of rows) {
    const compact: PlayerIndexRow = alias
      ? [id, name, hint ?? "", alias]
      : hint
        ? [id, name, hint]
        : [id, name]
    const words = foldName(alias ?? name).split(" ")
    const letters = new Set<string>()
    for (const word of words) {
      const first = word[0]
      if (first && first >= "A" && first <= "Z") letters.add(first.toLowerCase())
    }
    for (const letter of letters) {
      ;(shards[letter] ??= []).push(compact)
    }
  }
  return shards
}

// A word-initial shard covers every prefix and multi-word match. For interior
// matches (e.g. "onal" in Ronaldo), fetch only rows missing from that shard.
// Keep compact rows in the same display order as the initial-letter shards.
export function avrupaInfixShards(rows: PlayerIndexRow[]): Record<string, PlayerIndexRow[]> {
  const shards: Record<string, PlayerIndexRow[]> = {}
  const alphabet = "abcdefghijklmnopqrstuvwxyz"
  for (const a of alphabet) for (const b of alphabet) shards[a + b] = []
  for (const [id, name, hint, alias] of rows) {
    const words = foldName(alias ?? name).toLowerCase().split(" ")
    const initials = new Set(words.map((word) => word[0]))
    const key = words.join("")
    const pairs = new Set<string>()
    for (let i = 0; i + 1 < key.length; i++) {
      if (!initials.has(key[i])) pairs.add(key.slice(i, i + 2))
    }
    const row: PlayerIndexRow = alias ? [id, name, hint ?? "", alias] : hint ? [id, name, hint] : [id, name]
    for (const pair of pairs) shards[pair]?.push(row)
  }
  return shards
}

// Club rows: the display name, plus rows found by the Transfermarkt name and aliases.
// `names` gives the Süper Lig mode's name for the Turkish clubs.
export function avrupaTeams(europe: Europe, names: Map<number, string>): PlayerIndexRow[] {
  const rows: PlayerIndexRow[] = []
  for (const [key, club] of Object.entries(europe.clubs)) {
    const id = Number(key)
    const name = names.get(id) ?? club.name
    rows.push([id, name, ""])
    const keys = new Set([searchKey(name)])
    for (const alias of [club.name, club.tm, ...club.aliases]) {
      if (keys.has(searchKey(alias))) continue
      keys.add(searchKey(alias))
      rows.push([id, name, "", alias])
    }
  }
  return rows.sort((a, b) => a[1].localeCompare(b[1], "tr") || (a[3] ?? "").localeCompare(b[3] ?? ""))
}
