import fs from "node:fs"
import path from "node:path"

export type Stint = {
  player: number
  season: number
  club: number
  apps: number
  goals: number
  assists: number
  minutes: number
  number: number | null
}

export type Player = { name: string; nat: string[]; pos: string }

export type Dataset = {
  players: Map<number, Player>
  clubs: Map<number, { name: string }>
  stints: Stint[]
  byPlayer: Map<number, Stint[]>
  seasons: number[]
}

const DATA_DIR = process.env.SUPERLIG_DIR ?? path.resolve(__dirname, "../../data/superlig")

function read<T>(file: string): T {
  return JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), "utf8")) as T
}

export function loadDataset(): Dataset {
  const players = new Map(
    Object.entries(read<Record<string, Player>>("players.json")).map(([id, player]) => [Number(id), player])
  )
  const clubs = new Map(
    Object.entries(read<Record<string, { name: string }>>("clubs.json")).map(([id, club]) => [Number(id), club])
  )
  const raw = read<{ rows: number[][] }>("stints.json")
  const stints = raw.rows.map(([player, season, club, apps, goals, assists, minutes, number]) => ({
    player,
    season,
    club,
    apps,
    goals,
    assists,
    minutes,
    number: number ?? null,
  }))
  const byPlayer = new Map<number, Stint[]>()
  for (const stint of stints) {
    const list = byPlayer.get(stint.player) ?? []
    list.push(stint)
    byPlayer.set(stint.player, list)
  }
  const seasons = [...new Set(stints.map((stint) => stint.season))].sort((a, b) => a - b)
  return { players, clubs, stints, byPlayer, seasons }
}

// Season ids follow Transfermarkt: 2024 = 2024/25.
export function seasonLabel(season: number): string {
  return `${season}/${String(season + 1).slice(-2)}`
}

export function currentSeason(dateKey: string): number {
  const [year, month] = dateKey.split("-").map(Number)
  return month >= 7 ? year : year - 1
}

export function clubName(data: Dataset, club: number): string {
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

export function playerHint(data: Dataset, stints: Stint[]): string {
  const first = Math.min(...stints.map((stint) => stint.season))
  const last = Math.max(...stints.map((stint) => stint.season))
  const span = first === last ? seasonLabel(first) : `${first}-${last + 1}`
  return `${clubName(data, mainClub(stints))} · ${span}`
}
