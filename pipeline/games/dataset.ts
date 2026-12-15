import { createHash } from "node:crypto"
import fs from "node:fs"
import path from "node:path"
import { STATS_SEASON } from "@/lib/games/season"
import type { PlayerIndexRow } from "@/lib/games/types"
import { countryLabel, positionLabel } from "./labels"

export type Stint = {
  player: number
  season: number
  club: number
  apps: number
  goals: number
  assists: number
  minutes: number
  number: number | null
  yellow: number
  secondYellow: number
  red: number
  subsOn: number
  subsOff: number
  age: number | null
}

export type Player = { name: string; nat: string[]; pos: string }

export type Dataset = {
  players: Map<number, Player>
  clubs: Map<number, { name: string }>
  stints: Stint[]
  byPlayer: Map<number, Stint[]>
  seasons: number[]
}

// Only the fields used for club membership. A Cup appearance must never change league stats.
export type Appearance = Pick<Stint, "player" | "club" | "season" | "apps"> & { cupOnly?: true }
export type Rosters = Pick<Dataset, "players" | "clubs"> & {
  stints: Appearance[]
  byPlayer: Map<number, Appearance[]>
}

const DATA_DIR = process.env.SUPERLIG_DIR ?? path.resolve(__dirname, "../../data/superlig")

function read<T>(file: string): T {
  return JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), "utf8")) as T
}

// Default window for choosing daily puzzles. Pass 0 for player search, valid answers and career totals.
export const GAMES_FROM = 2000

export function loadDataset(from = GAMES_FROM): Dataset {
  const players = new Map(
    Object.entries(read<Record<string, Player>>("players.json")).map(([id, player]) => [Number(id), player])
  )
  const clubs = new Map(
    Object.entries(read<Record<string, { name: string }>>("clubs.json")).map(([id, club]) => [Number(id), club])
  )
  const raw = read<{ rows: number[][] }>("stints.json")
  const stints = raw.rows.map(
    ([player, season, club, apps, goals, assists, minutes, number, yellow, secondYellow, red, subsOn, subsOff, age]) => ({
      player,
      season,
      club,
      apps,
      goals,
      assists,
      minutes,
      number: number ?? null,
      yellow: yellow ?? 0,
      secondYellow: secondYellow ?? 0,
      red: red ?? 0,
      subsOn: subsOn ?? 0,
      subsOff: subsOff ?? 0,
      age: age ?? null,
    })
  )
    .filter((stint) => stint.season >= from && stint.apps > 0)
  const byPlayer = new Map<number, Stint[]>()
  for (const stint of stints) {
    const list = byPlayer.get(stint.player) ?? []
    list.push(stint)
    byPlayer.set(stint.player, list)
  }
  const seasons = [...new Set(stints.map((stint) => stint.season))].sort((a, b) => a - b)
  return { players, clubs, stints, byPlayer, seasons }
}

type CupData = { rows: [number, number, number, number][]; players: Record<string, Player> }

// Combine appearances for the same club and season once. League-only consumers keep using loadDataset.
export function withCup(league: Dataset, cup = read<CupData>("cup.json")): Rosters {
  const players = new Map(league.players)
  for (const [id, info] of Object.entries(cup.players)) {
    if (!players.has(Number(id))) players.set(Number(id), info)
  }
  const key = (player: number, season: number, club: number) => `${player}:${season}:${club}`
  const combined = new Map<string, Appearance>()
  for (const { player, season, club, apps } of league.stints) {
    if (apps > 0) combined.set(key(player, season, club), { player, season, club, apps })
  }
  const seasons = new Set(league.seasons)
  for (const [player, season, club, apps] of cup.rows) {
    if (!seasons.has(season) || apps < 1) continue
    const id = key(player, season, club)
    if (!players.has(player) || !league.clubs.has(club)) throw new Error(`Unknown Cup appearance: ${id}`)
    const existing = combined.get(id)
    if (existing) existing.apps += apps
    else combined.set(id, { player, season, club, apps, cupOnly: true })
  }
  const stints = [...combined.values()].sort((a, b) => a.season - b.season)
  const byPlayer = new Map<number, Appearance[]>()
  for (const stint of stints) {
    const list = byPlayer.get(stint.player) ?? []
    list.push(stint)
    byPlayer.set(stint.player, list)
  }
  return { players, clubs: league.clubs, stints, byPlayer }
}

// Season ids follow Transfermarkt: 2024 = 2024/25.
export function seasonLabel(season: number): string {
  return `${season}/${String(season + 1).slice(-2)}`
}

export function currentSeason(dateKey: string): number {
  const [year, month] = dateKey.split("-").map(Number)
  return month >= 7 ? year : year - 1
}

export function clubName(data: Rosters, club: number): string {
  return data.clubs.get(club)?.name ?? String(club)
}

export function totals(stints: Stint[]) {
  return stints.reduce(
    (sum, stint) => ({ apps: sum.apps + stint.apps, goals: sum.goals + stint.goals }),
    { apps: 0, goals: 0 }
  )
}

export function mainClub(stints: Stint[]): number {
  const apps = new Map<number, number>()
  for (const stint of stints) apps.set(stint.club, (apps.get(stint.club) ?? 0) + stint.apps)
  return [...apps].sort((a, b) => b[1] - a[1])[0][0]
}

export function careerSpan(stints: Appearance[]): string {
  const first = Math.min(...stints.map((stint) => stint.season))
  const last = Math.max(...stints.map((stint) => stint.season))
  if (first === last) return seasonLabel(first)
  if (last === STATS_SEASON) return `${seasonLabel(first)}–${seasonLabel(last)}`
  return `${first}-${last + 1}`
}

export function playerHint(data: Dataset, stints: Stint[]): string {
  return `${clubName(data, mainClub(stints))} · ${careerSpan(stints)}`
}

export function playerIndex(data: Rosters, ids?: Set<number>): PlayerIndexRow[] {
  const rows = [...data.byPlayer]
    .filter(([id]) => !ids || ids.has(id))
    .map(([id, stints]) => ({ id, name: data.players.get(id)?.name ?? String(id), stints }))
  const counts = new Map<string, number>()
  for (const row of rows) counts.set(row.name, (counts.get(row.name) ?? 0) + 1)
  const namesakes = new Map<string, PlayerIndexRow[]>()
  const index = rows.map(({ id, name, stints }): PlayerIndexRow => {
    if (counts.get(name) === 1) return [id, name, ""]
    const span = careerSpan(stints)
    const row: PlayerIndexRow = [id, name, span]
    const key = `${name}:${span}`
    namesakes.set(key, [...(namesakes.get(key) ?? []), row])
    return row
  })
  // Two players can share both the same name and season. Avoid hinting at the answer club.
  for (const group of namesakes.values()) {
    if (group.length < 2) continue
    for (const row of group) {
      const position = data.players.get(row[0])?.pos
      if (position) row[2] += ` (${positionLabel(position)})`
    }
  }
  return index.sort((a, b) => a[1].localeCompare(b[1], "tr") || a[0] - b[0])
}

// Keep historic puzzle labels intact while using Turkish names for the picker.
const nationLabels: Record<string, string> = {
  Bahrain: "Bahreyn",
  Indonesia: "Endonezya",
  "Jugoslawien (SFR)": "Yugoslavya",
  Luxembourg: "Lüksemburg",
  Malaysia: "Malezya",
  Philippines: "Filipinler",
  "Sao Tome and Principe": "São Tomé ve Príncipe",
  "The Gambia": "Gambiya",
  "Trinidad and Tobago": "Trinidad ve Tobago",
  "United Arab Emirates": "Birleşik Arap Emirlikleri",
}

export function nationIndex(data: Rosters) {
  const groups = new Map<string, number[]>()
  for (const playerId of data.byPlayer.keys()) {
    const raw = data.players.get(playerId)?.nat[0]?.trim()
    if (!raw) continue
    const name = nationLabels[raw] ?? countryLabel(raw)
    const group = groups.get(name) ?? []
    group.push(playerId)
    groups.set(name, group)
  }

  const playersByNation: Record<number, number[]> = {}
  const nations: PlayerIndexRow[] = []
  for (const [name, players] of groups) {
    // Rooms and cached clients outlive a build. Adding a nation must not renumber existing picks.
    const id = createHash("sha256").update(name).digest().readUInt32BE(0) + 1
    if (playersByNation[id]) throw new Error(`duello: duplicate nation ID for ${name}`)
    playersByNation[id] = players.sort((a, b) => a - b)
    nations.push([id, name, ""])
  }
  nations.sort((a, b) => a[1].localeCompare(b[1], "tr"))
  return { nations, playersByNation }
}
