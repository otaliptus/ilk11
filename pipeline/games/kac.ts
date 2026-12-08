import fs from "node:fs"
import path from "node:path"
import { seededRandom, shuffle } from "@/lib/games/rng"
import type { KacQuestion } from "@/lib/games/types"
import { type Dataset, type Stint, GAMES_FROM, careerSpan, clubName, loadDataset, mainClub, seasonLabel, totals } from "./dataset"
import { type CoachRow, readCoaches } from "./hoca"

const ROOT = path.resolve(__dirname, "../..")
// Galatasaray, Fenerbahçe, Beşiktaş, Trabzonspor
const BIG = [141, 36, 114, 449]
const TOP = [...BIG, 6890]
// Clubs with many Süper Lig seasons since 2000/01.
const CLUBS = [
  ...TOP,
  20, 2381, 3205, 820, 589, 2293, 126, 524, 868, 10484, 833, 152, 11282, 1467, 825, 120, 1264, 1506, 19771,
]
// [season of the rename, name before it, name from then on]
const ERA_NAMES: Record<number, [number, string, string]> = {
  6890: [2014, "İstanbul BB", "Başakşehir"],
  2944: [2014, "Ankaraspor", "Osmanlıspor"],
  19771: [2017, "Akhisar Belediyespor", "Akhisarspor"],
}
// Last completed season. Totals of players still playing stop here and say so.
const LAST = 2025
const UNTIL = `${seasonLabel(LAST)} sezonu sonuna kadar`
// In 2011/12 the top eight went on to play-offs; tables, fixtures and stints have the regular season only.
const PLAYOFF_SEASON = 2011
const NO_PLAYOFF = `${seasonLabel(PLAYOFF_SEASON)} play-off hariç`
// Clubs that withdrew mid-season; their rows count forfeits.
const WITHDRAWN = ["2009:2944", "2022:7775", "2022:2832"]
const DERBY_WINDOWS: Array<[number, number]> = [
  [2000, LAST],
  [2000, 2009],
  [2010, 2019],
  [2020, LAST],
  [2000, 2004],
  [2005, 2009],
  [2010, 2014],
  [2015, 2019],
  [2005, 2014],
  [LAST - 9, LAST],
]
// Home-and-away splits only over the longer windows.
const VENUE_WINDOWS = DERBY_WINDOWS.slice(0, 4)
const DAY_SIZE = 5

export type KacKind = "club" | "player" | "season" | "transfer" | "history"

const MAX_PER_DAY: Record<KacKind, number> = { club: 1, player: 2, season: 2, transfer: 2, history: 2 }

// tags: questions sharing a tag never meet on one day (same player, club season, derby pair or coach).
export type KacCandidate = KacQuestion & { kind: KacKind; tags: string[] }

type TableRow = { pos: number; club: string; p: number; w: number; d: number; gf: number; ga: number; pts: number }
type Table = { season: number; rows: TableRow[] }
type Transfer = {
  season: number
  direction: "in" | "out"
  club: number
  player: number
  name: string
  other: number
  otherName: string
  fee: number
}
type Fixture = { season: number; home: number; away: number; hg: number; ag: number }

export type KacSources = {
  data: Dataset
  tables: Table[]
  transfers: Transfer[]
  fixtures: Fixture[]
  coaches: CoachRow[]
  today: string
}

function readJson<T>(file: string): T {
  return JSON.parse(fs.readFileSync(path.join(ROOT, file), "utf8")) as T
}

// Every season, so careers and club spells that began before 2000/01 can be left out.
export function readKacSources(today: string): KacSources {
  return {
    data: loadDataset(0),
    tables: readJson("data/superlig/tables.json"),
    transfers: readJson("data/ilk10-sources/transfers.json"),
    fixtures: readJson("data/superlig/fixtures.json"),
    coaches: readCoaches(),
    today,
  }
}

// Transfermarkt names as Turkish fans say them.
const FOREIGN_CLUBS: Record<string, string> = {
  "1.FC Union Berlin": "Union Berlin",
  "AC Milan": "Milan",
  "AC Perugia": "Perugia",
  "AC Sparta Praha": "Sparta Prag",
  "AEK Athens": "AEK",
  "AS Saint-Étienne": "Saint-Étienne",
  "Al-Ettifaq FC": "Al-Ettifaq",
  "Atlético Paranaense": "Athletico Paranaense",
  "BSC Young Boys": "Young Boys",
  "Bayer 04 Leverkusen": "Leverkusen",
  "Bologna FC 1909": "Bologna",
  "CD Santa Clara": "Santa Clara",
  "CR Flamengo": "Flamengo",
  "CSKA Moscow": "CSKA Moskova",
  "Cagliari Calcio": "Cagliari",
  "Clermont Foot 63": "Clermont",
  "Club Brugge KV": "Club Brugge",
  "Dalian Professional": "Dalian",
  "Desportivo Brasil Ltda (SP)": "Desportivo Brasil",
  "FC Lorient": "Lorient",
  "FC Metz": "Metz",
  "FC Toulouse": "Toulouse",
  "GD Estoril Praia": "Estoril",
  "Grêmio Foot-Ball Porto Alegrense": "Grêmio",
  "Hertha BSC": "Hertha Berlin",
  "Lekhwiya SC": "Lekhwiya",
  "Levante UD": "Levante",
  "Metalist Kharkiv": "Metalist Harkov",
  "Málaga CF": "Málaga",
  "NEC Nijmegen": "NEC",
  "Rangers FC": "Rangers",
  "Sociedade Esportiva Palmeiras": "Palmeiras",
  "Sunderland AFC": "Sunderland",
  "US Sassuolo": "Sassuolo",
  "VfB Stuttgart": "Stuttgart",
  "Zamalek SC": "Zamalek",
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

// Named as in the busiest season there.
function stintClub(data: Dataset, stints: Stint[], club: number): string {
  const busiest = stints.filter((stint) => stint.club === club).sort((a, b) => b.apps - a.apps)[0]
  return eraName(data, club, busiest.season)
}

function transferClub(data: Dataset, club: number, otherName: string, season: number): string {
  if (data.clubs.has(club)) return eraName(data, club, season)
  const name = otherName.trim()
  return FOREIGN_CLUBS[name] ?? name.replace(/\s*\(.*\)$/, "")
}

function playerName(data: Dataset, player: number): string {
  return data.players.get(player)?.name ?? String(player)
}

function appsAt(stints: Stint[], clubs: number[]): number {
  return stints.filter((stint) => clubs.includes(stint.club)).reduce((sum, stint) => sum + stint.apps, 0)
}

const CLUB_STATS = [
  ["pts", "kaç puan topladı?", "puan"],
  ["gf", "kaç gol attı?", "gol"],
  ["ga", "kaç gol yedi?", "gol"],
  ["w", "kaç maç kazandı?", "galibiyet"],
] as const

// Top clubs every season; others when they finished top three or last with 22 points or fewer or 75+ conceded.
function clubQuestions({ data, tables }: KacSources): KacCandidate[] {
  const out: KacCandidate[] = []
  for (const table of tables) {
    if (table.season < GAMES_FROM || table.season > LAST) continue
    for (const row of table.rows) {
      const club = Number(row.club)
      if (WITHDRAWN.includes(`${table.season}:${club}`) || (table.season === PLAYOFF_SEASON && row.pos <= 8)) continue
      const worst = row.pos === table.rows.length && (row.pts <= 22 || row.ga >= 75)
      if (!TOP.includes(club) && row.pos > 3 && !worst) continue
      const name = eraName(data, club, table.season)
      const deducted = row.w * 3 + row.d - row.pts
      for (const [stat, ask, unit] of CLUB_STATS) {
        out.push({
          id: `club:${club}:${table.season}:${stat}`,
          kind: "club",
          text: `${seasonLabel(table.season)} Süper Lig sezonunda ${name} ${ask}`,
          detail: stat === "pts" && deducted > 0 ? `${row.p} maç · ${deducted} puan silindi` : `${row.p} maç`,
          answer: row[stat],
          unit,
          tags: [`c${club}`],
        })
      }
    }
  }
  return out
}

// Apps (100+) and goals for one club, then for the whole Süper Lig career. A long-time club counts only for a
// known player; a top-club striker needs 20+ goals from 50+ apps. Players still playing get totals up to LAST.
function playerQuestions({ data }: KacSources): KacCandidate[] {
  const out: KacCandidate[] = []
  for (const [player, all] of data.byPlayer) {
    const done = all.filter((stint) => stint.season <= LAST)
    if (done.length === 0) continue
    const name = playerName(data, player)
    const tags = [`p${player}`]
    const until = (stints: Stint[]) => (stints.some((stint) => stint.season >= LAST) ? `${UNTIL} ` : "")
    const career = totals(done)
    const famous = appsAt(done, TOP) >= 30 || career.apps >= 200 || career.goals >= 50
    // The largest one-club total, so a career question doesn't repeat it.
    const best = { apps: 0, goals: 0 }

    for (const club of new Set(done.map((stint) => stint.club))) {
      const at = all.filter((stint) => stint.club === club)
      if (Math.min(...at.map((stint) => stint.season)) < GAMES_FROM) continue
      const atDone = at.filter((stint) => stint.season <= LAST)
      const sum = totals(atDone)
      const top = TOP.includes(club)
      const apps = (top || (famous && CLUBS.includes(club))) && sum.apps >= 100
      const goals = top ? (sum.apps >= 100 && sum.goals >= 10) || (sum.apps >= 50 && sum.goals >= 20) : apps && sum.goals >= 20
      const prefix = `${name}, ${until(at)}${stintClub(data, at, club)} formasıyla Süper Lig'de`
      const base = { kind: "player" as const, detail: careerSpan(atDone), tags }
      if (apps) {
        out.push({ ...base, id: `player:${player}:${club}:apps`, text: `${prefix} kaç maça çıktı?`, answer: sum.apps, unit: "maç" })
        best.apps = Math.max(best.apps, sum.apps)
      }
      if (goals) {
        out.push({ ...base, id: `player:${player}:${club}:goals`, text: `${prefix} kaç gol attı?`, answer: sum.goals, unit: "gol" })
        best.goals = Math.max(best.goals, sum.goals)
      }
    }

    if (!famous || Math.min(...all.map((stint) => stint.season)) < GAMES_FROM) continue
    const sum = career
    const prefix = `${name}, ${until(all)}Süper Lig'de toplam`
    const base = { kind: "player" as const, detail: `${stintClub(data, done, mainClub(done))} · ${careerSpan(done)}`, tags }
    if (sum.apps >= 150 && best.apps < sum.apps * 0.9) {
      out.push({ ...base, id: `career:${player}:apps`, text: `${prefix} kaç maça çıktı?`, answer: sum.apps, unit: "maç" })
    }
    if ((sum.goals >= 50 || (sum.apps >= 150 && sum.goals >= 20)) && best.goals < sum.goals * 0.9) {
      out.push({ ...base, id: `career:${player}:goals`, text: `${prefix} kaç gol attı?`, answer: sum.goals, unit: "gol" })
    }
  }
  return out
}

// 20+ goals; 15+ at a long-time club; 12+ for a top-club player or a 100-match regular.
function seasonQuestions({ data, tables }: KacSources): KacCandidate[] {
  const playoff = new Set(
    tables.find((table) => table.season === PLAYOFF_SEASON)?.rows.filter((row) => row.pos <= 8).map((row) => Number(row.club))
  )
  const out: KacCandidate[] = []
  for (const [player, stints] of data.byPlayer) {
    const known = appsAt(stints, TOP) > 0 || totals(stints).apps >= 100
    const bySeason = new Map<number, Stint[]>()
    for (const stint of stints) bySeason.set(stint.season, [...(bySeason.get(stint.season) ?? []), stint])
    for (const [season, list] of bySeason) {
      if (season < GAMES_FROM || season > LAST) continue
      const goals = list.reduce((sum, stint) => sum + stint.goals, 0)
      const ok = goals >= 20 || (goals >= 15 && list.some((stint) => CLUBS.includes(stint.club))) || (goals >= 12 && known)
      if (!ok) continue
      out.push({
        id: `season:${player}:${season}`,
        kind: "season",
        text: `${playerName(data, player)}, ${seasonLabel(season)} Süper Lig sezonunda ${list.length > 1 ? "toplam " : ""}kaç gol attı?`,
        detail: [
          list.map((stint) => eraName(data, stint.club, season)).join(", "),
          ...(season === PLAYOFF_SEASON && list.some((stint) => playoff.has(stint.club)) ? [NO_PLAYOFF] : []),
        ].join(" · "),
        answer: goals,
        unit: "gol",
        tags: [`p${player}`],
      })
    }
  }
  return out
}

// €3m+ when a big club buys or sells, otherwise €5m+ for a player with 50+ Süper Lig matches.
function transferQuestions({ data, transfers }: KacSources): KacCandidate[] {
  const out: KacCandidate[] = []
  const seen = new Set<string>()
  for (const transfer of transfers) {
    const [from, to] = transfer.direction === "in" ? [transfer.other, transfer.club] : [transfer.club, transfer.other]
    // A move between two Süper Lig clubs is listed by both.
    const id = `transfer:${transfer.season}:${transfer.player}:${from}:${to}`
    if (seen.has(id) || transfer.season < GAMES_FROM) continue
    seen.add(id)
    const big = BIG.includes(from) || BIG.includes(to)
    const stints = data.byPlayer.get(transfer.player) ?? []
    if (transfer.fee < (big ? 3_000_000 : 5_000_000) || (!big && totals(stints).apps < 50)) continue
    // A Turkish seller the player never played for is a data error.
    if (data.clubs.has(from) && !stints.some((stint) => stint.club === from)) continue
    const seller = transferClub(data, from, transfer.otherName, transfer.season)
    const buyer = transferClub(data, to, transfer.otherName, transfer.season)
    out.push({
      id,
      kind: "transfer",
      text: `${buyer}, ${transfer.season} yazında ${playerName(data, transfer.player)} için kaç milyon € ödedi?`,
      detail: `${seller} → ${buyer}`,
      answer: Math.round(transfer.fee / 1_000_000),
      unit: "milyon €",
      tags: [`p${transfer.player}`],
    })
  }
  return out
}

function windowLabel([from, to]: [number, number]): string {
  return `${seasonLabel(from)}–${seasonLabel(to)} arasında`
}

type Pair = { a: number; b: number; windows: Array<[number, number]>; venues: Array<[number, number]>; sides: boolean }

// Derbies among the top clubs over every window; the big four against long-time clubs over all seasons.
function pairs(): Pair[] {
  const out: Pair[] = []
  TOP.forEach((a, index) => {
    for (const b of TOP.slice(index + 1)) out.push({ a, b, windows: DERBY_WINDOWS, venues: VENUE_WINDOWS, sides: true })
  })
  for (const a of BIG) {
    for (const b of CLUBS.filter((club) => !TOP.includes(club))) out.push({ a, b, windows: [[GAMES_FROM, LAST]], venues: [], sides: false })
  }
  return out
}

const wins = (games: Fixture[], club: number) =>
  games.filter((game) => (game.home === club ? game.hg > game.ag : game.ag > game.hg)).length
const draws = (games: Fixture[]) => games.filter((game) => game.hg === game.ag).length
const goalsOf = (games: Fixture[], club: number) =>
  games.reduce((sum, game) => sum + (game.home === club ? game.hg : game.ag), 0)

// Wins, draws and goals in Süper Lig games between two clubs, overall and by home side. A window needs 6+ games.
function pairQuestions({ data, fixtures }: KacSources): KacCandidate[] {
  const out: KacCandidate[] = []
  for (const { a, b, windows, venues, sides } of pairs()) {
    const tags = [`d${a}-${b}`]
    const between = ([from, to]: [number, number]) =>
      fixtures.filter(
        (game) =>
          game.season >= from &&
          game.season <= to &&
          ((game.home === a && game.away === b) || (game.home === b && game.away === a))
      )

    // The big four met again in the 2011/12 play-offs.
    const detail = (games: Fixture[], [from, to]: [number, number]) =>
      BIG.includes(a) && BIG.includes(b) && from <= PLAYOFF_SEASON && PLAYOFF_SEASON <= to
        ? `${games.length} maç · ${NO_PLAYOFF}`
        : `${games.length} maç`

    for (const window of windows) {
      const games = between(window)
      if (games.length < 6) continue
      const name = (club: number) => eraName(data, club, window[1])
      const prefix = `${windowLabel(window)} Süper Lig'deki ${name(a)}–${name(b)} maçlarında`
      const base = { kind: "history" as const, detail: detail(games, window), tags }
      const id = `derby:${a}:${b}:${window[0]}:${window[1]}`
      out.push(
        { ...base, id: `${id}:${a}`, text: `${prefix} ${name(a)} kaç kez kazandı?`, answer: wins(games, a), unit: "galibiyet" },
        { ...base, id: `${id}:${b}`, text: `${prefix} ${name(b)} kaç kez kazandı?`, answer: wins(games, b), unit: "galibiyet" },
        { ...base, id: `${id}:draw`, text: `${prefix} kaç maç berabere bitti?`, answer: draws(games), unit: "beraberlik" },
        { ...base, id: `${id}:goals`, text: `${prefix} toplam kaç gol atıldı?`, answer: goalsOf(games, a) + goalsOf(games, b), unit: "gol" }
      )
      if (sides) {
        out.push(
          { ...base, id: `${id}:goals:${a}`, text: `${prefix} ${name(a)} kaç gol attı?`, answer: goalsOf(games, a), unit: "gol" },
          { ...base, id: `${id}:goals:${b}`, text: `${prefix} ${name(b)} kaç gol attı?`, answer: goalsOf(games, b), unit: "gol" }
        )
      }
    }

    for (const window of venues) {
      for (const [home, away] of [
        [a, b],
        [b, a],
      ]) {
        const games = between(window).filter((game) => game.home === home)
        if (games.length < 6) continue
        const name = (club: number) => eraName(data, club, window[1])
        const prefix = `${windowLabel(window)} Süper Lig'deki ${name(home)}–${name(away)} maçlarında (ev sahibi ${name(home)})`
        const base = { kind: "history" as const, detail: detail(games, window), tags }
        const id = `venue:${home}:${away}:${window[0]}:${window[1]}`
        out.push(
          { ...base, id: `${id}:${home}`, text: `${prefix} ${name(home)} kaç kez kazandı?`, answer: wins(games, home), unit: "galibiyet" },
          { ...base, id: `${id}:${away}`, text: `${prefix} ${name(away)} kaç kez kazandı?`, answer: wins(games, away), unit: "galibiyet" },
          { ...base, id: `${id}:draw`, text: `${prefix} kaç maç berabere bitti?`, answer: draws(games), unit: "beraberlik" }
        )
      }
    }
  }
  return out
}

// Players who played for both clubs of a pair, for pairs with at least five.
function sharedQuestions({ data }: KacSources): KacCandidate[] {
  const out: KacCandidate[] = []
  const members = new Map<number, Set<number>>()
  for (const stint of data.stints) {
    if (stint.season < GAMES_FROM || stint.season > LAST || stint.apps === 0) continue
    members.set(stint.club, (members.get(stint.club) ?? new Set()).add(stint.player))
  }
  for (const { a, b } of pairs()) {
    const both = [...(members.get(a) ?? [])].filter((player) => members.get(b)?.has(player)).length
    if (both < 5) continue
    out.push({
      id: `shared:${a}:${b}`,
      kind: "history",
      text: `${windowLabel([GAMES_FROM, LAST])} hem ${clubName(data, a)} hem ${clubName(data, b)} formasıyla Süper Lig maçına çıkan kaç oyuncu var?`,
      detail: "",
      answer: both,
      unit: "oyuncu",
      tags: [`d${a}-${b}`],
    })
  }
  return out
}

// Finished reigns that include a Süper Lig season since 2000/01, all spells at the club added up:
// 50+ matches at a top club, 150+ elsewhere.
function coachQuestions({ data, tables, coaches, today }: KacSources): KacCandidate[] {
  const league = new Set(tables.flatMap((table) => table.rows.map((row) => `${table.season}:${row.club}`)))
  const inLeague = (row: CoachRow) => {
    for (let season = GAMES_FROM; season <= LAST; season += 1) {
      if (row.from <= `${season + 1}-06-30` && (row.to ?? today) >= `${season}-07-01` && league.has(`${season}:${row.club}`)) return true
    }
    return false
  }
  const spells = new Map<string, CoachRow[]>()
  for (const row of coaches) spells.set(`${row.coach}:${row.club}`, [...(spells.get(`${row.coach}:${row.club}`) ?? []), row])
  const out: KacCandidate[] = []
  for (const [key, rows] of spells) {
    const { coach, name, club } = rows[0]
    if (rows.some((row) => !row.from || !row.to || row.to > today) || !rows.some(inLeague)) continue
    const first = rows.map((row) => row.from).sort()[0]
    const last = rows.map((row) => row.to as string).sort().at(-1) as string
    const matches = rows.reduce((sum, row) => sum + row.matches, 0)
    if (matches < (TOP.includes(club) ? 50 : CLUBS.includes(club) ? 150 : Infinity)) continue
    const years = `${first.slice(0, 4)}-${last.slice(0, 4)}`
    out.push({
      id: `coach:${key}`,
      kind: "history",
      text: `${name}, ${eraName(data, club, Number(last.slice(0, 4)) - 1)} teknik direktörü olarak ${rows.length > 1 ? "toplam " : ""}kaç maçta takımın başındaydı?`,
      detail: rows.length > 1 ? `Tüm kulvarlar · ${rows.length} dönem · ${years}` : `Tüm kulvarlar · ${years}`,
      answer: matches,
      unit: "maç",
      tags: [`k${coach}`],
    })
  }
  return out
}

// Every question Kaç can ask.
export function kacPool(sources: KacSources): KacCandidate[] {
  return [
    ...clubQuestions(sources),
    ...playerQuestions(sources),
    ...seasonQuestions(sources),
    ...transferQuestions(sources),
    ...pairQuestions(sources),
    ...sharedQuestions(sources),
    ...coachQuestions(sources),
  ].sort((a, b) => a.id.localeCompare(b.id))
}

function fitsDay(candidate: KacCandidate, picked: KacCandidate[], caps: Record<KacKind, number>): boolean {
  if (picked.filter((other) => other.kind === candidate.kind).length >= caps[candidate.kind]) return false
  return !candidate.tags.some((tag) => picked.some((other) => other.tags.includes(tag)))
}

// Each kind first gets its share of the day by what is left of it, fractions settled at random,
// so every kind runs down at the same pace. Caps rise by one only on a day nothing else fits.
export function generateKac(dateKey: string, pool: KacCandidate[], used: Set<string>): KacQuestion[] {
  const random = seededRandom(`kac:${dateKey}`)
  const open = pool.filter((candidate) => !used.has(candidate.id))
  const caps = { ...MAX_PER_DAY }
  const picked: KacCandidate[] = []
  const pick = (kind?: KacKind) => {
    const fits = open.filter((candidate) => (!kind || candidate.kind === kind) && fitsDay(candidate, picked, caps))
    if (fits.length > 0) picked.push(fits[Math.floor(random() * fits.length)])
    return fits.length > 0
  }
  for (const kind of shuffle(Object.keys(caps) as KacKind[], random)) {
    const share = (DAY_SIZE * open.filter((candidate) => candidate.kind === kind).length) / open.length
    for (let n = Math.floor(share) + (random() < share % 1 ? 1 : 0); n > 0 && picked.length < DAY_SIZE && pick(kind); n -= 1);
  }
  while (picked.length < DAY_SIZE) {
    if (pick()) continue
    if (Object.values(caps).every((cap) => cap >= DAY_SIZE)) throw new Error(`kac: no questions left for ${dateKey}`)
    for (const kind of Object.keys(caps) as KacKind[]) caps[kind] += 1
  }
  return picked.map(({ id, text, detail, answer, unit }) => ({ id, text, detail, answer, unit }))
}
