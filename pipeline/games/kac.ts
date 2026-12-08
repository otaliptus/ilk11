import fs from "node:fs"
import path from "node:path"
import { seededRandom } from "@/lib/games/rng"
import type { KacQuestion } from "@/lib/games/types"
import { type Dataset, type Stint, GAMES_FROM, careerSpan, clubName, mainClub, seasonLabel, totals } from "./dataset"

const ROOT = path.resolve(__dirname, "../..")
const BIG = [141, 36, 114, 449]
// The big four and clubs with many Süper Lig seasons since 2000/01.
const CLUBS = [
  ...BIG,
  6890, 20, 2381, 3205, 820, 589, 2293, 126, 524, 868, 10484, 833, 152, 11282, 1467, 825, 120, 1264, 1506, 19771,
]
// [season of the rename, name before it, name from then on]
const ERA_NAMES: Record<number, [number, string, string]> = {
  6890: [2014, "İstanbul BB", "Başakşehir"],
  2944: [2014, "Ankaraspor", "Osmanlıspor"],
  19771: [2017, "Akhisar Belediyespor", "Akhisarspor"],
}
// 2011/12 ended with play-offs; tables.json has the regular season only.
const SKIP_SEASONS = [2011]
const MIN_FEE = 5_000_000
const DAY_SIZE = 5

export type KacKind = "club" | "career" | "season" | "transfer"

const MAX_PER_DAY: Record<KacKind, number> = { club: DAY_SIZE - 1, career: 2, season: 2, transfer: 2 }

export type KacCandidate = KacQuestion & { kind: KacKind; players: number[]; club?: number }

type TableRow = { club: string; p: number; w: number; gf: number; ga: number; pts: number }
export type Table = { season: number; rows: TableRow[] }
export type Transfer = {
  season: number
  direction: "in" | "out"
  club: number
  player: number
  name: string
  other: number
  otherName: string
  fee: number
}

export function readTables(): Table[] {
  return JSON.parse(fs.readFileSync(path.join(ROOT, "data/superlig/tables.json"), "utf8")) as Table[]
}

export function readTransfers(): Transfer[] {
  return JSON.parse(fs.readFileSync(path.join(ROOT, "data/ilk10-sources/transfers.json"), "utf8")) as Transfer[]
}

// Transfermarkt names as Turkish fans say them.
const FOREIGN_CLUBS: Record<string, string> = {
  "AC Milan": "Milan",
  "AC Perugia": "Perugia",
  "ACF Fiorentina": "Fiorentina",
  "AS Monaco": "Monaco",
  "AS Nancy-Lorraine": "Nancy",
  "AS Roma": "Roma",
  "Ajax Amsterdam": "Ajax",
  "Al-Ahli Dubai Club (- 2017)": "Al-Ahli Dubai",
  "Al-Ahli SFC": "Al-Ahli",
  "Al-Duhail SC": "Al-Duhail",
  "Al-Hilal SFC": "Al-Hilal",
  "Al-Jazira Club": "Al-Jazira",
  "Al-Nassr FC": "Al-Nassr",
  "Al-Sadd SC": "Al-Sadd",
  "Al-Wasl SC": "Al-Wasl",
  "Angers SCO": "Angers",
  "Arsenal FC": "Arsenal",
  "Atlético de Madrid": "Atletico Madrid",
  "Bolton Wanderers": "Bolton",
  "Brighton & Hove Albion": "Brighton",
  "CA River Plate": "River Plate",
  "Celta de Vigo": "Celta Vigo",
  "Chelsea FC": "Chelsea",
  "Cruzeiro Esporte Clube": "Cruzeiro",
  "Dynamo Kyiv": "Dinamo Kiev",
  "Dynamo Moscow": "Dinamo Moskova",
  "FC Augsburg": "Augsburg",
  "FC Basel 1893": "Basel",
  "FC Bayern Munich": "Bayern Münih",
  "FC Copenhagen": "Kopenhag",
  "FC Midtjylland": "Midtjylland",
  "FC Nantes": "Nantes",
  "FC Porto": "Porto",
  "FC Schalke 04": "Schalke 04",
  "Fulham FC": "Fulham",
  "GNK Dinamo Zagreb": "Dinamo Zagreb",
  "Genoa CFC": "Genoa",
  "Inter Milan": "Inter",
  "Juventus FC": "Juventus",
  "KAA Gent": "Gent",
  "KVC Westerlo": "Westerlo",
  "LOSC Lille": "Lille",
  "Liverpool FC": "Liverpool",
  "Lokomotiv Moscow": "Lokomotiv Moskova",
  "OGC Nice": "Nice",
  "Olympiacos Piraeus": "Olympiakos",
  "Olympique Lyon": "Lyon",
  "Olympique Marseille": "Marsilya",
  "Paris Saint-Germain": "PSG",
  "Parma Calcio 1913": "Parma",
  "Polonia Warsaw": "Polonia Varşova",
  "RC Lens": "Lens",
  "RCD Mallorca": "Mallorca",
  "Rapid Vienna": "Rapid Viyana",
  "Red Bull Salzburg": "Salzburg",
  "SC Bastia": "Bastia",
  "SC Braga": "Braga",
  "SC Freiburg": "Freiburg",
  "SL Benfica": "Benfica",
  "SS Lazio": "Lazio",
  "SSC Napoli": "Napoli",
  "Sevilla FC": "Sevilla",
  "Shanghai Greenland Shenhua": "Shanghai Shenhua",
  "Southampton FC": "Southampton",
  "Spartak Moscow": "Spartak Moskova",
  "Sport Club Corinthians Paulista": "Corinthians",
  "Sporting CP": "Sporting Lizbon",
  "St. Louis CITY SC": "St. Louis City",
  "Stade Rennais FC": "Rennes",
  "São Paulo Futebol Clube": "São Paulo",
  "TSG 1899 Hoffenheim": "Hoffenheim",
  "Torino FC": "Torino",
  "Tottenham Hotspur": "Tottenham",
  "Udinese Calcio": "Udinese",
  "Valencia CF": "Valencia",
  "VfL Wolfsburg": "Wolfsburg",
  "Villarreal CF": "Villarreal",
  "Vitória Guimarães SC": "Vitória Guimarães",
  "Zenit St. Petersburg": "Zenit",
}

function eraName(data: Dataset, club: number, season: number): string {
  const era = ERA_NAMES[club]
  return era ? era[season < era[0] ? 1 : 2] : clubName(data, club)
}

// Main club, named as it was in the player's busiest season there, and the career span.
function careerHint(data: Dataset, stints: Stint[]): string {
  const club = mainClub(stints)
  const busiest = stints.filter((stint) => stint.club === club).sort((a, b) => b.apps - a.apps)[0]
  return `${eraName(data, club, busiest.season)} · ${careerSpan(stints)}`
}

function transferClub(data: Dataset, club: number, otherName: string, season: number): string {
  if (data.clubs.has(club)) return eraName(data, club, season)
  const name = otherName.trim()
  return FOREIGN_CLUBS[name] ?? name.replace(/\s*\(.*\)$/, "")
}

function playerName(data: Dataset, player: number): string {
  return data.players.get(player)?.name ?? String(player)
}

const CLUB_STATS = [
  ["pts", "kaç puan topladı?", "puan"],
  ["gf", "kaç gol attı?", "gol"],
  ["ga", "kaç gol yedi?", "gol"],
  ["w", "kaç maç kazandı?", "galibiyet"],
] as const

// Every question Kaç can ask. `data` must come from loadDataset(0) so careers that began before 2000/01 are left out.
// `current` is the running season: its table, goals and players are not used.
export function kacPool(data: Dataset, tables: Table[], transfers: Transfer[], current: number): KacCandidate[] {
  const pool: KacCandidate[] = []

  for (const table of tables) {
    if (table.season < GAMES_FROM || table.season >= current || SKIP_SEASONS.includes(table.season)) continue
    for (const row of table.rows) {
      const club = Number(row.club)
      if (!CLUBS.includes(club)) continue
      const name = eraName(data, club, table.season)
      for (const [stat, ask, unit] of CLUB_STATS) {
        pool.push({
          id: `club:${club}:${table.season}:${stat}`,
          kind: "club",
          text: `${seasonLabel(table.season)} Süper Lig sezonunda ${name} ${ask}`,
          detail: `${row.p} maç`,
          answer: row[stat],
          unit,
          players: [],
          club,
        })
      }
    }
  }

  for (const [player, stints] of data.byPlayer) {
    const name = playerName(data, player)
    const sum = totals(stints)
    const bigApps = stints.filter((stint) => BIG.includes(stint.club)).reduce((total, stint) => total + stint.apps, 0)
    const bySeason = new Map<number, Stint[]>()
    for (const stint of stints) bySeason.set(stint.season, [...(bySeason.get(stint.season) ?? []), stint])
    for (const [season, list] of bySeason) {
      const goals = list.reduce((total, stint) => total + stint.goals, 0)
      if (season < GAMES_FROM || season >= current || goals < 15) continue
      // At a smaller club only a 20-goal season, a big-four player or a 100-match regular is known.
      const known = goals >= 20 || bigApps > 0 || sum.apps >= 100 || list.some((stint) => CLUBS.includes(stint.club))
      if (!known) continue
      pool.push({
        id: `season:${player}:${season}`,
        kind: "season",
        text: `${name}, ${seasonLabel(season)} Süper Lig sezonunda ${list.length > 1 ? "toplam " : ""}kaç gol attı?`,
        detail: list.map((stint) => eraName(data, stint.club, season)).join(", "),
        answer: goals,
        unit: "gol",
        players: [player],
      })
    }

    // Careers that began in 2000/01 or later and are over: no Süper Lig match for two seasons, or 32+ in the last one.
    const first = Math.min(...bySeason.keys())
    const last = Math.max(...bySeason.keys())
    const age = bySeason.get(last)?.[0].age ?? 0
    if (first < GAMES_FROM || last >= current || (last === current - 1 && age < 32)) continue
    if (bigApps < 30 && sum.apps < 200 && sum.goals < 50) continue
    const detail = careerHint(data, stints)
    const career = { kind: "career" as const, detail, players: [player] }
    if (sum.apps >= 150) {
      pool.push({ ...career, id: `career:${player}:apps`, text: `${name}, Süper Lig'de toplam kaç maça çıktı?`, answer: sum.apps, unit: "maç" })
    }
    if (sum.goals >= 50 || (sum.apps >= 150 && sum.goals >= 20)) {
      pool.push({ ...career, id: `career:${player}:goals`, text: `${name}, Süper Lig'de toplam kaç gol attı?`, answer: sum.goals, unit: "gol" })
    }
  }

  const seen = new Set<string>()
  for (const transfer of transfers) {
    const [from, to] = transfer.direction === "in" ? [transfer.other, transfer.club] : [transfer.club, transfer.other]
    // A move between two Süper Lig clubs is listed by both.
    const id = `transfer:${transfer.season}:${transfer.player}:${from}:${to}`
    if (seen.has(id) || transfer.fee < MIN_FEE || transfer.season < GAMES_FROM) continue
    seen.add(id)
    const stints = data.byPlayer.get(transfer.player) ?? []
    if (totals(stints).apps < 50 && !BIG.includes(from) && !BIG.includes(to)) continue
    // A Turkish seller the player never played for is a data error.
    if (data.clubs.has(from) && !stints.some((stint) => stint.club === from)) continue
    const seller = transferClub(data, from, transfer.otherName, transfer.season)
    const buyer = transferClub(data, to, transfer.otherName, transfer.season)
    pool.push({
      id,
      kind: "transfer",
      text: `${buyer}, ${transfer.season} yazında ${playerName(data, transfer.player)} için kaç milyon € ödedi?`,
      detail: `${seller} → ${buyer}`,
      answer: Math.round(transfer.fee / 1_000_000),
      unit: "milyon €",
      players: [transfer.player],
    })
  }

  return pool.sort((a, b) => a.id.localeCompare(b.id))
}

function fitsDay(candidate: KacCandidate, picked: KacCandidate[]): boolean {
  if (picked.filter((other) => other.kind === candidate.kind).length >= MAX_PER_DAY[candidate.kind]) return false
  if (candidate.club !== undefined && picked.some((other) => other.club === candidate.club)) return false
  return !candidate.players.some((player) => picked.some((other) => other.players.includes(player)))
}

// Uniform picks from what is left, so every kind runs down at the same pace.
export function generateKac(dateKey: string, pool: KacCandidate[], used: Set<string>): KacQuestion[] {
  const random = seededRandom(`kac:${dateKey}`)
  const open = pool.filter((candidate) => !used.has(candidate.id))
  const picked: KacCandidate[] = []
  while (picked.length < DAY_SIZE) {
    const fits = open.filter((candidate) => fitsDay(candidate, picked))
    if (fits.length === 0) throw new Error(`kac: no questions left for ${dateKey}`)
    picked.push(fits[Math.floor(random() * fits.length)])
  }
  return picked.map(({ id, text, detail, answer, unit }) => ({ id, text, detail, answer, unit }))
}
