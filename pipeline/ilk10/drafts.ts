// Adds Transfermarkt-derived İlk10 questions to data/ilk10/questions.json as drafts.
// Existing questions are left untouched. A list is skipped on a tie at 10th place, an answer
// missing from the autocomplete registry, or 8+ answers shared with another question.
// Usage: npx tsx pipeline/ilk10/drafts.ts

import fs from "node:fs"
import path from "node:path"
import { getTurkeyDateKey } from "@/lib/date"
import { type Stint, currentSeason, loadDataset, seasonLabel } from "../games/dataset"
import { type Draft, type Ranked, type TeamRanked, appendDrafts, draft, fmt, teamTopTen, topTen } from "./common"

const data = loadDataset(0)
const lastComplete = currentSeason(getTurkeyDateKey(new Date())) - 1
const all = data.stints.filter((stint) => stint.season <= lastComplete)
type TableRow = { pos: number; club: string; p: number; w: number; d: number; l: number; gf: number; ga: number; pts: number }
const tables = (
  JSON.parse(fs.readFileSync(path.join(process.env.SUPERLIG_DIR ?? path.resolve(__dirname, "../../data/superlig"), "tables.json"), "utf8")) as Array<{ season: number; rows: TableRow[] }>
).filter((table) => table.season <= lastComplete)

const TM = "https://www.transfermarkt.com/super-lig/startseite/wettbewerb/TR1"
const range = (from: number) => `${seasonLabel(from)}–${seasonLabel(lastComplete)}`
const source = (from: number) => ({ label: `Transfermarkt Süper Lig ${seasonLabel(from)}+`, url: TM })

// ---- coverage: first season of the unbroken run up to lastComplete where a column is filled in ----

const seasons = [...new Set(all.map((stint) => stint.season))].sort((a, b) => a - b)
const FIRST = seasons[0]
const sum = (stints: Stint[], key: (stint: Stint) => number) => stints.reduce((total, stint) => total + key(stint), 0)
const matches = new Map(tables.map((table) => [table.season, table.rows.reduce((total, row) => total + row.p, 0) / 2]))

function coveredFrom(ok: (stints: Stint[], season: number) => boolean): number {
  let from = lastComplete
  for (let season = lastComplete; season >= FIRST; season -= 1) {
    if (!ok(all.filter((stint) => stint.season === season), season)) break
    from = season
  }
  return from
}

const ASSISTS_FROM = coveredFrom((stints) => sum(stints, (s) => s.assists) >= 0.5 * sum(stints, (s) => s.goals))
const CARDS_FROM = coveredFrom((stints, season) => sum(stints, (s) => s.yellow) >= 3 * (matches.get(season) ?? Infinity))
const SUBS_FROM = coveredFrom((stints, season) => sum(stints, (s) => s.subsOn) >= 3 * (matches.get(season) ?? Infinity))
const NUMBERS_FROM = coveredFrom((stints) => stints.filter((s) => s.number !== null).length >= 0.6 * stints.length)
const AGE_FROM = coveredFrom((stints) => stints.filter((s) => s.age !== null).length >= 0.95 * stints.length)

console.log(
  `[ilk10-drafts] data ${seasonLabel(FIRST)} assists ${seasonLabel(ASSISTS_FROM)} cards ${seasonLabel(CARDS_FROM)} subs ${seasonLabel(SUBS_FROM)} numbers ${seasonLabel(NUMBERS_FROM)} age ${seasonLabel(AGE_FROM)}`
)

// ---- helpers ----

const nameOf = (player: number) => data.players.get(player)?.name ?? String(player)
const clubOf = (club: number) => data.clubs.get(club)?.name ?? String(club)
const nat = (player: number) => data.players.get(player)?.nat?.[0] ?? ""
const pos = (player: number) => data.players.get(player)?.pos ?? ""
const turkish = (player: number) => (data.players.get(player)?.nat ?? []).includes("Türkiye")
const since = (from: number) => all.filter((stint) => stint.season >= from)

function totalsBy(stints: Stint[], value: (stint: Stint) => number, unit: string): Ranked[] {
  const sums = new Map<number, number>()
  for (const stint of stints) sums.set(stint.player, (sums.get(stint.player) ?? 0) + value(stint))
  return [...sums].filter(([, v]) => v > 0).map(([id, v]) => ({ id, name: nameOf(id), value: v, score: `${fmt(v)} ${unit}` }))
}

// Each player's best single season, with the season and club in the score label.
function bestSeason(stints: Stint[], value: (stint: Stint) => number, unit: string): Ranked[] {
  const bySeason = new Map<string, { player: number; season: number; clubs: Set<number>; value: number }>()
  for (const stint of stints) {
    const key = `${stint.player}:${stint.season}`
    const entry = bySeason.get(key) ?? { player: stint.player, season: stint.season, clubs: new Set<number>(), value: 0 }
    entry.value += value(stint)
    entry.clubs.add(stint.club)
    bySeason.set(key, entry)
  }
  const best = new Map<number, { season: number; clubs: Set<number>; value: number }>()
  for (const entry of bySeason.values()) {
    const current = best.get(entry.player)
    if (!current || entry.value > current.value) best.set(entry.player, entry)
  }
  return [...best]
    .filter(([, entry]) => entry.value > 0)
    .map(([id, entry]) => ({
      id,
      name: nameOf(id),
      value: entry.value,
      score: `${fmt(entry.value)} ${unit} · ${seasonLabel(entry.season)} ${[...entry.clubs].map(clubOf).join("/")}`,
    }))
}

function countBy(stints: Stint[], key: (stint: Stint) => number, unit: string): Ranked[] {
  const sets = new Map<number, Set<number>>()
  for (const stint of stints) sets.set(stint.player, (sets.get(stint.player) ?? new Set<number>()).add(key(stint)))
  return [...sets].map(([id, set]) => ({ id, name: nameOf(id), value: set.size, score: `${set.size} ${unit}` }))
}

const plural = (word: string) => {
  const vowel = [...word.toLocaleLowerCase("tr-TR")].reverse().find((char) => "aıoueiöü".includes(char))
  return `${word}${vowel && "aıou".includes(vowel) ? "lar" : "ler"}`
}

function clubsWith(stints: Stint[], minSeasons: number): number[] {
  const bySeason = new Map<number, Set<number>>()
  for (const stint of stints) bySeason.set(stint.club, (bySeason.get(stint.club) ?? new Set<number>()).add(stint.season))
  return [...bySeason].filter(([, set]) => set.size >= minSeasons).map(([club]) => club)
}

const GS = 141
const FB = 36
const BJK = 114
const TS = 449
const BSK = 6890
const BURSA = 20
const BIG = [GS, FB, BJK, TS]
const MAJOR = [...BIG, BSK, BURSA]

const drafts: Array<Draft | null> = []
const add = (entry: Draft | null) => drafts.push(entry)

// ---- first batch (2000/01+) ----

{
  const legacy = since(2000)
  const r = range(2000)
  const src = source(2000)
  const top = (stints: Stint[], key: "goals" | "apps" | "minutes", unit: string) => topTen(totalsBy(stints, (s) => s[key], unit), "player")
  for (const club of clubsWith(legacy, 10)) {
    const stints = legacy.filter((stint) => stint.club === club)
    add(draft("club-scorers", `tm-club-${club}-top-scorers`, `${clubOf(club)}: Süper Lig'de en çok gol (${r})`, "player", "all-time", src, top(stints, "goals", "gol")))
    add(draft("club-apps", `tm-club-${club}-most-apps`, `${clubOf(club)}: Süper Lig'de en çok maç (${r})`, "player", "all-time", src, top(stints, "apps", "maç")))
  }
  const foreign = legacy.filter((stint) => !turkish(stint.player))
  add(draft("foreign", "tm-superlig-foreign-top-scorers", `Süper Lig'de en çok gol atan yabancılar (${r})`, "player", "all-time", src, top(foreign, "goals", "gol")))
  add(draft("foreign", "tm-superlig-foreign-most-apps", `Süper Lig'de en çok maça çıkan yabancılar (${r})`, "player", "all-time", src, top(foreign, "apps", "maç")))
  add(draft("apps", "tm-superlig-most-apps", `Süper Lig'de en çok maça çıkanlar (${r})`, "player", "all-time", src, top(legacy, "apps", "maç")))
  for (let season = 2000; season <= lastComplete; season += 1) {
    const stints = legacy.filter((stint) => stint.season === season)
    add(draft("season-minutes", `tm-season-${season}-most-minutes`, `${seasonLabel(season)} Süper Lig'de en çok süre alanlar`, "player", "season-stats", src, top(stints, "minutes", "dk")))
  }
}

// ---- nationality and region ----

const DEMONYMS: Record<string, string> = {
  Brazil: "Brezilyalı", Portugal: "Portekizli", Nigeria: "Nijeryalı", Germany: "Alman", France: "Fransız",
  Serbia: "Sırp", Ghana: "Ganalı", Senegal: "Senegalli", Cameroon: "Kamerunlu", "Cote d'Ivoire": "Fildişili",
  "Bosnia-Herzegovina": "Bosnalı", Argentina: "Arjantinli", Poland: "Polonyalı", Croatia: "Hırvat",
  "Czech Republic": "Çek", Romania: "Romen", Morocco: "Faslı", Netherlands: "Hollandalı", Belgium: "Belçikalı",
  Spain: "İspanyol", Slovakia: "Slovak", Sweden: "İsveçli", Italy: "İtalyan", Mali: "Malili", Tunisia: "Tunuslu",
  Bulgaria: "Bulgar", England: "İngiliz", Albania: "Arnavut", "North Macedonia": "Makedon", Guinea: "Gineli",
  Norway: "Norveçli", Colombia: "Kolombiyalı", Egypt: "Mısırlı", Kosovo: "Kosovalı", Ukraine: "Ukraynalı",
  Denmark: "Danimarkalı", Austria: "Avusturyalı", Slovenia: "Sloven", Greece: "Yunan", Switzerland: "İsviçreli",
  Algeria: "Cezayirli", Hungary: "Macar", Georgia: "Gürcü", Uruguay: "Uruguaylı", Chile: "Şilili", Russia: "Rus",
  Australia: "Avustralyalı", Angola: "Angolalı", Azerbaijan: "Azerbaycanlı", Montenegro: "Karadağlı",
  Iran: "İranlı", Gabon: "Gabonlu", "South Africa": "Güney Afrikalı", "DR Congo": "Kongolu", Paraguay: "Paraguaylı",
  Finland: "Finli", Scotland: "İskoç", Japan: "Japon", "Korea, South": "Güney Koreli", "United States": "Amerikalı",
}

const REGIONS: Record<string, { label: string; countries: string[] }> = {
  africa: {
    label: "Afrikalılar",
    countries: ["Nigeria", "Ghana", "Senegal", "Cameroon", "Cote d'Ivoire", "Morocco", "DR Congo", "Mali", "Tunisia", "Guinea", "Egypt", "Algeria", "Cape Verde", "Burkina Faso", "Angola", "Congo", "Gabon", "South Africa", "The Gambia", "Togo", "Liberia", "Zambia", "Zimbabwe", "Benin", "Libya", "Kenya", "Sierra Leone", "Guinea-Bissau", "Mozambique", "Equatorial Guinea", "Niger", "Uganda", "Comoros", "Madagascar", "Mauritania", "Central African Republic", "Chad", "Sudan", "Burundi", "Rwanda", "Tanzania", "Ethiopia", "Namibia"],
  },
  southamerica: { label: "Güney Amerikalılar", countries: ["Brazil", "Argentina", "Colombia", "Uruguay", "Chile", "Paraguay", "Venezuela", "Peru", "Ecuador", "Bolivia"] },
  yugoslavia: { label: "eski Yugoslavya ülkelerinden futbolcular", countries: ["Serbia", "Croatia", "Bosnia-Herzegovina", "Slovenia", "Montenegro", "North Macedonia", "Kosovo", "Yugoslavia (Republic)", "Serbia and Montenegro"] },
  nordic: { label: "İskandinavlar", countries: ["Sweden", "Norway", "Denmark", "Finland", "Iceland"] },
  westeurope: { label: "Batı Avrupalılar", countries: ["Germany", "France", "Netherlands", "Belgium", "Portugal", "Spain", "Italy", "England", "Scotland", "Wales", "Ireland", "Northern Ireland", "Austria", "Switzerland", "Luxembourg"] },
}

{
  const src = source(FIRST)
  const r = range(FIRST)
  for (const [country, demonym] of Object.entries(DEMONYMS)) {
    const stints = all.filter((stint) => nat(stint.player) === country)
    const slug = country.toLowerCase().replace(/[^a-z]+/g, "-")
    add(draft("nationality-scorers", `tm-nat-${slug}-scorers`, `Süper Lig'de en çok gol atan ${plural(demonym)} (${r})`, "player", "all-time", src, topTen(totalsBy(stints, (s) => s.goals, "gol"), "player", { min: 6 })))
    add(draft("nationality-apps", `tm-nat-${slug}-apps`, `Süper Lig'de en çok maça çıkan ${plural(demonym)} (${r})`, "player", "all-time", src, topTen(totalsBy(stints, (s) => s.apps, "maç"), "player", { min: 40 })))
  }
  for (const [key, region] of Object.entries(REGIONS)) {
    const stints = all.filter((stint) => region.countries.includes(nat(stint.player)))
    add(draft("region-scorers", `tm-region-${key}-scorers`, `Süper Lig'de en çok gol atan ${region.label} (${r})`, "player", "all-time", src, topTen(totalsBy(stints, (s) => s.goals, "gol"), "player")))
    add(draft("region-apps", `tm-region-${key}-apps`, `Süper Lig'de en çok maça çıkan ${region.label} (${r})`, "player", "all-time", src, topTen(totalsBy(stints, (s) => s.apps, "maç"), "player")))
  }
}

// ---- positions ----

const POSITION_GROUPS: Record<string, { label: string; positions: string[] }> = {
  gk: { label: "kaleciler", positions: ["Goalkeeper"] },
  cb: { label: "stoperler", positions: ["Centre-Back", "Sweeper", "Defender"] },
  fb: { label: "bekler", positions: ["Left-Back", "Right-Back"] },
  dm: { label: "ön liberolar", positions: ["Defensive Midfield"] },
  cm: { label: "merkez orta sahalar", positions: ["Central Midfield", "Midfield"] },
  am: { label: "ofansif orta sahalar", positions: ["Attacking Midfield"] },
  wing: { label: "kanat oyuncuları", positions: ["Left Winger", "Right Winger", "Left Midfield", "Right Midfield"] },
  cf: { label: "santrforlar", positions: ["Centre-Forward", "Second Striker", "Attack"] },
}
const inGroup = (...groups: string[]) => (stint: Stint) => groups.some((group) => POSITION_GROUPS[group].positions.includes(pos(stint.player)))

{
  const src = source(FIRST)
  const r = range(FIRST)
  for (const group of ["cb", "fb", "dm", "cm", "am", "wing"]) {
    add(draft("position-scorers", `tm-pos-${group}-scorers`, `Süper Lig'de en çok gol atan ${POSITION_GROUPS[group].label} (${r})`, "player", "all-time", src, topTen(totalsBy(all.filter(inGroup(group)), (s) => s.goals, "gol"), "player")))
  }
  for (const group of ["gk", "cb", "fb", "dm", "cf"]) {
    add(draft("position-apps", `tm-pos-${group}-apps`, `Süper Lig'de en çok maça çıkan ${POSITION_GROUPS[group].label} (${r})`, "player", "all-time", src, topTen(totalsBy(all.filter(inGroup(group)), (s) => s.apps, "maç"), "player")))
  }
  const assists = since(ASSISTS_FROM)
  for (const group of ["cb", "fb", "dm", "cf"]) {
    add(draft("position-assisters", `tm-pos-${group}-assisters`, `Süper Lig'de en çok asist yapan ${POSITION_GROUPS[group].label} (${range(ASSISTS_FROM)})`, "player", "all-time", source(ASSISTS_FROM), topTen(totalsBy(assists.filter(inGroup(group)), (s) => s.assists, "asist"), "player")))
  }
}

// ---- assists and goal contributions ----

{
  const assists = since(ASSISTS_FROM)
  const r = range(ASSISTS_FROM)
  const src = source(ASSISTS_FROM)
  add(draft("assists", "tm-assists-all", `Süper Lig'de en çok asist yapanlar (${r})`, "player", "all-time", src, topTen(totalsBy(assists, (s) => s.assists, "asist"), "player")))
  add(draft("assists", "tm-assists-turkish", `Süper Lig'de en çok asist yapan yerli futbolcular (${r})`, "player", "all-time", src, topTen(totalsBy(assists.filter((s) => turkish(s.player)), (s) => s.assists, "asist"), "player")))
  add(draft("assists", "tm-assists-foreign", `Süper Lig'de en çok asist yapan yabancılar (${r})`, "player", "all-time", src, topTen(totalsBy(assists.filter((s) => !turkish(s.player)), (s) => s.assists, "asist"), "player")))
  for (const club of clubsWith(assists, 10)) {
    const stints = assists.filter((stint) => stint.club === club)
    add(draft("club-assisters", `tm-club-${club}-assisters`, `${clubOf(club)}: Süper Lig'de en çok asist (${r})`, "player", "all-time", src, topTen(totalsBy(stints, (s) => s.assists, "asist"), "player", { min: 5 })))
  }
  add(draft("goal-contributions", "tm-contrib-all", `Süper Lig'de en çok gol + asist (${r})`, "player", "all-time", src, topTen(totalsBy(assists, (s) => s.goals + s.assists, "gol+asist"), "player")))
  for (const club of MAJOR) {
    const stints = assists.filter((stint) => stint.club === club)
    add(draft("goal-contributions", `tm-contrib-${club}`, `${clubOf(club)}: Süper Lig'de en çok gol + asist (${r})`, "player", "all-time", src, topTen(totalsBy(stints, (s) => s.goals + s.assists, "gol+asist"), "player")))
  }
}

// ---- clubs: foreign and Turkish scorers, goalkeepers, best seasons ----

{
  const src = source(FIRST)
  const r = range(FIRST)
  for (const club of clubsWith(all, 15)) {
    const stints = all.filter((stint) => stint.club === club)
    add(draft("club-foreign-scorers", `tm-club-${club}-foreign-scorers`, `${clubOf(club)}: Süper Lig'de en çok gol atan yabancılar (${r})`, "player", "all-time", src, topTen(totalsBy(stints.filter((s) => !turkish(s.player)), (s) => s.goals, "gol"), "player", { min: 5 })))
    add(draft("club-turkish-scorers", `tm-club-${club}-turkish-scorers`, `${clubOf(club)}: Süper Lig'de en çok gol atan yerli futbolcular (${r})`, "player", "all-time", src, topTen(totalsBy(stints.filter((s) => turkish(s.player)), (s) => s.goals, "gol"), "player", { min: 8 })))
    add(draft("club-goalkeepers", `tm-club-${club}-goalkeepers`, `${clubOf(club)}: Süper Lig'de en çok maça çıkan kaleciler (${r})`, "player", "all-time", src, topTen(totalsBy(stints.filter(inGroup("gk")), (s) => s.apps, "maç"), "player", { min: 5 })))
  }
  for (const club of MAJOR) {
    const stints = all.filter((stint) => stint.club === club)
    add(draft("club-best-season", `tm-club-${club}-best-season-scorers`, `${clubOf(club)}: bir Süper Lig sezonunda en çok gol atanlar (${r})`, "player", "season-stats", src, topTen(bestSeason(stints, (s) => s.goals, "gol"), "player")))
  }
}

// ---- single-season records ----

{
  const src = source(FIRST)
  const r = range(FIRST)
  add(draft("season-record", "tm-record-season-goals-turkish", `Bir Süper Lig sezonunda en çok gol atan yerli futbolcular (${r})`, "player", "season-stats", src, topTen(bestSeason(all.filter((s) => turkish(s.player)), (s) => s.goals, "gol"), "player")))
  add(draft("season-record", "tm-record-season-goals-defenders", `Bir Süper Lig sezonunda en çok gol atan defans oyuncuları (${r})`, "player", "season-stats", src, topTen(bestSeason(all.filter(inGroup("cb", "fb")), (s) => s.goals, "gol"), "player")))
  add(draft("season-record", "tm-record-season-goals-midfielders", `Bir Süper Lig sezonunda en çok gol atan orta saha oyuncuları (${r})`, "player", "season-stats", src, topTen(bestSeason(all.filter(inGroup("dm", "cm", "am")), (s) => s.goals, "gol"), "player")))
  add(draft("season-record", "tm-record-season-assisters", `Bir Süper Lig sezonunda en çok asist yapanlar (${range(ASSISTS_FROM)})`, "player", "season-stats", source(ASSISTS_FROM), topTen(bestSeason(since(ASSISTS_FROM), (s) => s.assists, "asist"), "player")))
}

// ---- season by season: top scorers, top assists, champions ----

{
  const coveredGoals = new Set([2021, 2022, 2023, 2024, 2025])
  for (const season of seasons) {
    const stints = all.filter((stint) => stint.season === season)
    const src = source(season)
    if (!coveredGoals.has(season)) {
      add(draft("season-scorers", `tm-season-${season}-scorers`, `${seasonLabel(season)} Süper Lig'in en golcüleri`, "player", "season-stats", src, topTen(totalsBy(stints, (s) => s.goals, "gol"), "player")))
    }
    if (season >= ASSISTS_FROM && season < 2022) {
      add(draft("season-assisters", `tm-season-${season}-assisters`, `${seasonLabel(season)} Süper Lig'in en çok asist yapanları`, "player", "season-stats", src, topTen(totalsBy(stints, (s) => s.assists, "asist"), "player")))
    }
    const champion = tables.find((table) => table.season === season)?.rows.find((row) => row.pos === 1)
    if (champion) {
      const club = Number(champion.club)
      add(draft("champion-squad", `tm-champion-${season}-minutes`, `${seasonLabel(season)} şampiyonu ${clubOf(club)}: en çok süre alanlar`, "player", "title-race", src, topTen(totalsBy(stints.filter((s) => s.club === club), (s) => s.minutes, "dk"), "player")))
    }
  }
}

// ---- shirt numbers ----

{
  const numbered = since(NUMBERS_FROM)
  const r = range(NUMBERS_FROM)
  const src = source(NUMBERS_FROM)
  for (const club of MAJOR) {
    for (const number of [1, 7, 9, 10, 11]) {
      const stints = numbered.filter((s) => s.club === club && s.number === number)
      add(draft("club-shirt-number", `tm-club-${club}-number-${number}`, `${clubOf(club)}: ${number} numaralı formayla en çok maça çıkanlar (${r})`, "player", "all-time", src, topTen(totalsBy(stints, (s) => s.apps, "maç"), "player", { min: 8 })))
    }
  }
  for (const number of [7, 9, 10, 11]) {
    add(draft("shirt-number-scorers", `tm-number-${number}-scorers`, `Süper Lig'de ${number} numaralı formayla en çok gol atanlar (${r})`, "player", "all-time", src, topTen(totalsBy(numbered.filter((s) => s.number === number), (s) => s.goals, "gol"), "player")))
  }
}

// ---- careers: clubs, seasons, minutes per goal ----

{
  const src = source(FIRST)
  const r = range(FIRST)
  add(draft("journeymen", "tm-career-most-clubs", `Süper Lig'de en çok kulübün formasını giyenler (${r})`, "player", "all-time", src, topTen(countBy(all, (s) => s.club, "kulüp"), "player")))
  add(draft("journeymen", "tm-career-most-clubs-scored", `Süper Lig'de en çok farklı kulüpte gol atanlar (${r})`, "player", "all-time", src, topTen(countBy(all.filter((s) => s.goals > 0), (s) => s.club, "kulüp"), "player")))
  add(draft("longevity", "tm-career-most-seasons", `Süper Lig'de en çok sezon forma giyenler (${r})`, "player", "all-time", src, topTen(countBy(all, (s) => s.season, "sezon"), "player")))
  const goals = new Map<number, number>()
  const minutes = new Map<number, number>()
  for (const stint of all) {
    goals.set(stint.player, (goals.get(stint.player) ?? 0) + stint.goals)
    minutes.set(stint.player, (minutes.get(stint.player) ?? 0) + stint.minutes)
  }
  const perGoal = (min: number, max: number): Ranked[] =>
    [...goals]
      .filter(([, g]) => g >= min && g <= max)
      .map(([id, g]) => {
        const value = Math.round((minutes.get(id) ?? 0) / g)
        return { id, name: nameOf(id), value, score: `${value} dk/gol · ${g} gol` }
      })
  add(draft("minutes-per-goal", "tm-career-minutes-per-goal", `Süper Lig'de gol başına en az dakika (en az 50 gol, ${r})`, "player", "all-time", src, topTen(perGoal(50, Infinity), "player", { order: "asc" })))
  add(draft("minutes-per-goal", "tm-career-minutes-per-goal-25", `Süper Lig'de gol başına en az dakika (25-49 gol, ${r})`, "player", "all-time", src, topTen(perGoal(25, 49), "player", { order: "asc" })))
}

// ---- discipline and substitutions ----

{
  const cards = since(CARDS_FROM)
  const r = range(CARDS_FROM)
  const src = source(CARDS_FROM)
  add(draft("cards", "tm-cards-yellow", `Süper Lig'de en çok sarı kart görenler (${r})`, "player", "all-time", src, topTen(totalsBy(cards, (s) => s.yellow, "sarı"), "player")))
  add(draft("cards", "tm-cards-red", `Süper Lig'de en çok kırmızı kart görenler (${r})`, "player", "all-time", src, topTen(totalsBy(cards, (s) => s.red + s.secondYellow, "kırmızı"), "player")))
  add(draft("cards", "tm-cards-yellow-season", `Bir Süper Lig sezonunda en çok sarı kart görenler (${r})`, "player", "season-stats", src, topTen(bestSeason(cards, (s) => s.yellow, "sarı"), "player")))
  for (const club of BIG) {
    add(draft("club-cards", `tm-club-${club}-yellow`, `${clubOf(club)}: Süper Lig'de en çok sarı kart görenler (${r})`, "player", "all-time", src, topTen(totalsBy(cards.filter((s) => s.club === club), (s) => s.yellow, "sarı"), "player")))
  }

  const subs = since(SUBS_FROM)
  const rs = range(SUBS_FROM)
  const ss = source(SUBS_FROM)
  add(draft("substitutes", "tm-subs-on", `Süper Lig'de en çok yedekten oyuna girenler (${rs})`, "player", "all-time", ss, topTen(totalsBy(subs, (s) => s.subsOn, "kez"), "player")))
  add(draft("substitutes", "tm-subs-off", `Süper Lig'de en çok oyundan alınanlar (${rs})`, "player", "all-time", ss, topTen(totalsBy(subs, (s) => s.subsOff, "kez"), "player")))
  add(draft("substitutes", "tm-subs-full", `Süper Lig'de en çok maçı baştan sona oynayanlar (${rs})`, "player", "all-time", ss, topTen(totalsBy(subs, (s) => Math.max(0, s.apps - s.subsOn - s.subsOff), "maç"), "player")))
  for (const club of BIG) {
    add(draft("club-substitutes", `tm-club-${club}-subs-on`, `${clubOf(club)}: Süper Lig'de en çok yedekten oyuna girenler (${rs})`, "player", "all-time", ss, topTen(totalsBy(subs.filter((s) => s.club === club), (s) => s.subsOn, "kez"), "player")))
  }
}

// ---- age ----

{
  const aged = since(AGE_FROM).filter((stint) => stint.age !== null)
  const r = range(AGE_FROM)
  const src = source(AGE_FROM)
  const young = aged.filter((s) => (s.age ?? 99) <= 20)
  const old = aged.filter((s) => (s.age ?? 0) >= 34)
  add(draft("young", "tm-age-young-scorers", `Süper Lig'de 21 yaşından önce en çok gol atanlar (${r})`, "player", "all-time", src, topTen(totalsBy(young, (s) => s.goals, "gol"), "player")))
  add(draft("young", "tm-age-young-apps", `Süper Lig'de 21 yaşından önce en çok maça çıkanlar (${r})`, "player", "all-time", src, topTen(totalsBy(young, (s) => s.apps, "maç"), "player")))
  for (const club of BIG) {
    add(draft("club-young", `tm-club-${club}-young-apps`, `${clubOf(club)}: 21 yaşından önce en çok maça çıkanlar (${r})`, "player", "all-time", src, topTen(totalsBy(young.filter((s) => s.club === club), (s) => s.apps, "maç"), "player")))
  }
  add(draft("veteran", "tm-age-old-scorers", `Süper Lig'de 34 yaşından sonra en çok gol atanlar (${r})`, "player", "all-time", src, topTen(totalsBy(old, (s) => s.goals, "gol"), "player")))
  add(draft("veteran", "tm-age-old-apps", `Süper Lig'de 34 yaşından sonra en çok maça çıkanlar (${r})`, "player", "all-time", src, topTen(totalsBy(old, (s) => s.apps, "maç"), "player")))
}

// ---- club pairs ----

{
  const src = source(FIRST)
  const r = range(FIRST)
  const pairs: Array<[number, number]> = [
    [TS, GS], [TS, FB], [TS, BJK], [BSK, GS], [BSK, FB], [BSK, BJK], [BURSA, TS], [BURSA, GS], [BURSA, FB], [BURSA, BJK],
    [GS, FB], [GS, BJK], [FB, BJK],
  ]
  for (const [a, b] of pairs) {
    const inA = new Set(all.filter((s) => s.club === a).map((s) => s.player))
    const inB = new Set(all.filter((s) => s.club === b).map((s) => s.player))
    const both = all.filter((s) => (s.club === a || s.club === b) && inA.has(s.player) && inB.has(s.player))
    add(draft("club-pair", `tm-pair-${a}-${b}`, `Hem ${clubOf(a)} hem ${clubOf(b)} formasıyla en çok Süper Lig maçına çıkanlar (${r})`, "player", "club-overlap", src, topTen(totalsBy(both, (s) => s.apps, "maç"), "player")))
  }
}

// ---- teams (2000/01+, every club there is already in the team autocomplete) ----

{
  const r = range(2000)
  const src = source(2000)
  const recent = tables.filter((table) => table.season >= 2000)
  const ISTANBUL = new Set(["Galatasaray", "Fenerbahçe", "Beşiktaş", "Başakşehir", "Kasımpaşa", "İstanbulspor", "Fatih Karagümrük", "Eyüpspor", "Ümraniyespor", "Pendikspor"])
  const anatolian = (club: number) => !ISTANBUL.has(clubOf(club))
  const teamTotals = (value: (row: TableRow) => number, unit: string, keep: (club: number) => boolean = () => true): TeamRanked[] => {
    const sums = new Map<number, number>()
    for (const table of recent) {
      for (const row of table.rows) {
        const club = Number(row.club)
        if (keep(club)) sums.set(club, (sums.get(club) ?? 0) + value(row))
      }
    }
    return [...sums].map(([club, v]) => ({ name: clubOf(club), value: v, score: `${fmt(v)} ${unit}` }))
  }
  const teamBest = (value: (row: TableRow) => number, unit: string, keep: (club: number) => boolean = () => true): TeamRanked[] => {
    const best = new Map<number, { value: number; season: number }>()
    for (const table of recent) {
      for (const row of table.rows) {
        const club = Number(row.club)
        if (!keep(club)) continue
        const current = best.get(club)
        if (!current || value(row) > current.value) best.set(club, { value: value(row), season: table.season })
      }
    }
    return [...best].map(([club, entry]) => ({ name: clubOf(club), value: entry.value, score: `${fmt(entry.value)} ${unit} · ${seasonLabel(entry.season)}` }))
  }
  add(draft("team-totals", "tm-team-anatolian-points", `Süper Lig'de en çok puan toplayan Anadolu kulüpleri (${r})`, "team", "all-time", src, teamTopTen(teamTotals((row) => row.pts, "puan", anatolian))))
  add(draft("team-totals", "tm-team-scorers", `Süper Lig'de en çok gol atan takımlar (${r})`, "team", "all-time", src, teamTopTen(teamTotals((row) => row.gf, "gol"))))
  add(draft("team-totals", "tm-team-conceded", `Süper Lig'de en çok gol yiyen takımlar (${r})`, "team", "all-time", src, teamTopTen(teamTotals((row) => row.ga, "gol"))))
  add(draft("team-totals", "tm-team-wins", `Süper Lig'de en çok galibiyet alan takımlar (${r})`, "team", "all-time", src, teamTopTen(teamTotals((row) => row.w, "galibiyet"))))
  add(draft("team-season", "tm-team-best-season-anatolian", `Bir Süper Lig sezonunda en çok puan toplayan Anadolu kulüpleri (${r})`, "team", "season-stats", src, teamTopTen(teamBest((row) => row.pts, "puan", anatolian))))
  add(draft("team-season", "tm-team-best-season-draws", `Bir Süper Lig sezonunda en çok berabere kalan takımlar (${r})`, "team", "season-stats", src, teamTopTen(teamBest((row) => row.d, "beraberlik"))))
  add(draft("team-season", "tm-team-worst-season-conceded", `Bir Süper Lig sezonunda en çok gol yiyen takımlar (${r})`, "team", "season-stats", src, teamTopTen(teamBest((row) => row.ga, "gol"))))
}

appendDrafts(drafts, "ilk10-drafts")
