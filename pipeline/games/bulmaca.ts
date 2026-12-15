import { BULMACA_MAX_SIZE, BULMACA_WORDS, bulmacaCells, foldAnswer, foldLetter, wordCells } from "@/lib/games/bulmaca"
import { eraClubName } from "@/lib/games/club-names"
import { kimGroup } from "@/lib/games/kim"
import { foldName } from "@/lib/games/normalize"
import { seededRandom } from "@/lib/games/rng"
import type { BulmacaPuzzle, BulmacaWord } from "@/lib/games/types"
import { type Appearance, type Dataset, type Rosters, type Stint, clubName, seasonLabel } from "./dataset"
import { addDays } from "./schedule-file"

// Answers: players from 2000/01 on with this many Süper Lig apps in their whole career.
// Fame: apps, plus apps for a big club and goals counted extra. Grids prefer the better known.
export const BULMACA_MIN_APPS = 80
export const BULMACA_MIN_FAME = 130
export const BULMACA_BIG_CLUBS = [141, 36, 114, 449]
// Clubs with fewer Süper Lig seasons from 2000/01 come last in clues.
export const BULMACA_SMALL_CLUB_SEASONS = 10
export const BULMACA_MIN_LENGTH = 3
export const BULMACA_MAX_LENGTH = 8
// Clues use completed seasons only, from 2000/01.
export const BULMACA_FIRST_SEASON = 2000
// New days: answers are players with a Süper Lig app from 2010/11 on, and their clues use those seasons and clubs only.
export const BULMACA_PLAYERS_FROM = 2010
export const BULMACA_LAST_SEASON = 2025
// A clue season needs this many apps from the answer.
export const BULMACA_SEASON_APPS = 1
// Club top scorer and assist leader minimums; most apps needs a clear leader.
export const BULMACA_LEADER = { goals: 7, assists: 6, apps: 25 }
// A goal count clue needs this many goals.
export const BULMACA_GOALS = 5
// Each club of a two-club clue needs this many apps from the answer.
export const BULMACA_PAIR_APPS = 1
// Grids: at least this many crossing cells (8 words in a tree have 7) and this many word lengths.
export const BULMACA_MIN_CROSSINGS = 9
export const BULMACA_MIN_LENGTHS = 3
// No answer twice within this many days; each earlier use lowers an answer's weight by BULMACA_USE_COST.
export const BULMACA_REPEAT_DAYS = 40
export const BULMACA_USE_COST = 0.3
export const BULMACA_NUMBER_CLUES = 3
// Two days share at most this many answers.
export const BULMACA_SHARED = 2
const ATTEMPTS = 400

export type BulmacaKind = "number" | "scorer" | "goals" | "assists" | "apps" | "king" | "squad" | "pair"

// What a clue says, checked against the data. nat: a key of NATIONALITIES; group: a KIM_GROUPS index.
export type BulmacaFact =
  | { kind: "number"; club: number; season: number; number: number }
  | { kind: "scorer"; club: number; season: number }
  | { kind: "goals"; club: number; season: number; goals: number }
  | { kind: "assists"; club: number; season: number }
  | { kind: "apps"; club: number; season: number }
  | { kind: "king"; season: number }
  | { kind: "squad"; club: number; season: number; nat: string; group: number }
  | { kind: "pair"; clubs: [number, number]; nat: string }

export type BulmacaEntryWord = BulmacaWord & { fact: BulmacaFact }

// The schedule keeps each clue's fact; the published puzzle does not.
export type BulmacaEntry = { rows: number; cols: number; words: BulmacaEntryWord[] }

const PARTICLES = new Set(["al", "ben", "bin", "da", "das", "de", "del", "della", "den", "der", "di", "do", "dos", "du", "el", "la", "le", "ter", "van", "von"])
const TURKISH_CAPITALS = /^[A-ZÇĞİÖŞÜ]$/

const words = (name: string) => name.trim().split(/\s+/).filter((word) => !/^jr\.?$/i.test(word))

// The answer for a player: his surname, or his only name (Alex), in Turkish capitals with other accents dropped:
// Hakan Şükür → ŞÜKÜR, Bafétimbi Gomis → GOMİS, Samuel Eto'o → ETOO. null for names with a particle (Manuel da
// Costa, Rick van Drongelen), hyphenated surnames and lengths outside 3–8.
export function bulmacaAnswer(name: string): string | null {
  const list = words(name)
  if (list.slice(1).some((word) => PARTICLES.has(word.toLocaleLowerCase("tr")))) return null
  const last = (list.at(-1) ?? "").replace(/['’]/g, "")
  if (!last || last.includes("-")) return null
  let answer = ""
  for (const character of last) {
    const upper = character.toLocaleUpperCase("tr")
    if (TURKISH_CAPITALS.test(upper)) answer += upper
    else if (foldLetter(character)) answer += foldLetter(character)
    else return null
  }
  return answer.length >= BULMACA_MIN_LENGTH && answer.length <= BULMACA_MAX_LENGTH ? answer : null
}

// Every string a solver could enter for a player, folded: the last word, each part of a hyphenated one, and the
// surname with its particle (DACOSTA). Used to find clues that fit more than one answer.
export function answerKeys(name: string): string[] {
  const list = words(name)
  const keys = new Set<string>()
  const add = (text: string) => {
    const key = foldName(text).replace(/[^A-Z]/g, "")
    if (key) keys.add(key)
  }
  const last = list.at(-1) ?? ""
  add(last)
  for (const part of last.split("-")) add(part)
  const particle = list.findIndex((word, index) => index > 0 && PARTICLES.has(word.toLocaleLowerCase("tr")))
  if (particle > 0) add(list.slice(particle).join(""))
  return [...keys]
}

// Genitive and locative endings for club names that do not end in "spor"; those take 'un and 'da.
const CLUB_SUFFIXES: Record<string, [string, string]> = {
  Altay: ["'ın", "'da"],
  "Amed SK": ["'nın", "'da"],
  Ankaragücü: ["'nün", "'nde"],
  Başakşehir: ["'in", "'de"],
  Beşiktaş: ["'ın", "'ta"],
  "Bodrum FK": ["'nın", "'da"],
  "Çorum FK": ["'nın", "'da"],
  "Erzurumspor FK": ["'nın", "'da"],
  "Fatih Karagümrük": ["'ün", "'te"],
  Fenerbahçe: ["'nin", "'de"],
  Galatasaray: ["'ın", "'da"],
  "Gaziantep FK": ["'nın", "'da"],
  Gençlerbirliği: ["'nin", "'nde"],
  "Gençlerbirliği OFTAŞ": ["'ın", "'ta"],
  Göztepe: ["'nin", "'de"],
  Hacettepe: ["'nin", "'de"],
  Karşıyaka: ["'nın", "'da"],
  Kasımpaşa: ["'nın", "'da"],
  "İstanbul BB": ["'nin", "'de"],
  "Mersin İdmanyurdu": ["'nun", "'nda"],
  "Petrol Ofisi": ["'nin", "'nde"],
  Sarıyer: ["'in", "'de"],
  "Siirt Jetpa": ["'nın", "'da"],
}

export function clubSuffixes(name: string): [string, string] | null {
  return CLUB_SUFFIXES[name] ?? (name.endsWith("spor") ? ["'un", "'da"] : null)
}

// Transfermarkt nationality -> adjective. Others get no nationality clue.
export const NATIONALITIES: Record<string, string> = {
  Albania: "Arnavut",
  Algeria: "Cezayirli",
  Angola: "Angolalı",
  Argentina: "Arjantinli",
  Australia: "Avustralyalı",
  Austria: "Avusturyalı",
  Belarus: "Belaruslu",
  Belgium: "Belçikalı",
  Benin: "Beninli",
  Bolivia: "Bolivyalı",
  "Bosnia-Herzegovina": "Bosnalı",
  Brazil: "Brezilyalı",
  Bulgaria: "Bulgar",
  "Burkina Faso": "Burkinalı",
  Cameroon: "Kamerunlu",
  Canada: "Kanadalı",
  Chile: "Şilili",
  Colombia: "Kolombiyalı",
  Congo: "Kongolu",
  "Costa Rica": "Kosta Rikalı",
  "Cote d'Ivoire": "Fildişili",
  Croatia: "Hırvat",
  "Czech Republic": "Çek",
  Denmark: "Danimarkalı",
  "DR Congo": "Kongolu",
  Ecuador: "Ekvadorlu",
  Egypt: "Mısırlı",
  England: "İngiliz",
  Finland: "Finlandiyalı",
  France: "Fransız",
  Gabon: "Gabonlu",
  Georgia: "Gürcü",
  Germany: "Alman",
  Ghana: "Ganalı",
  Greece: "Yunan",
  Guinea: "Gineli",
  Hungary: "Macar",
  Iceland: "İzlandalı",
  Iran: "İranlı",
  Israel: "İsrailli",
  Italy: "İtalyan",
  Jamaica: "Jamaikalı",
  "Korea, South": "Güney Koreli",
  Kosovo: "Kosovalı",
  Liberia: "Liberyalı",
  Lithuania: "Litvanyalı",
  Mali: "Malili",
  Mexico: "Meksikalı",
  Montenegro: "Karadağlı",
  Morocco: "Faslı",
  Namibia: "Namibyalı",
  Netherlands: "Hollandalı",
  Nigeria: "Nijeryalı",
  "North Macedonia": "Makedon",
  Norway: "Norveçli",
  Paraguay: "Paraguaylı",
  Peru: "Perulu",
  Poland: "Polonyalı",
  Portugal: "Portekizli",
  Romania: "Romen",
  Russia: "Rus",
  Scotland: "İskoç",
  Senegal: "Senegalli",
  Serbia: "Sırp",
  Slovakia: "Slovak",
  Slovenia: "Sloven",
  "South Africa": "Güney Afrikalı",
  Spain: "İspanyol",
  Sweden: "İsveçli",
  Switzerland: "İsviçreli",
  Togo: "Togolu",
  Tunisia: "Tunuslu",
  Ukraine: "Ukraynalı",
  "United States": "Amerikalı",
  Uruguay: "Uruguaylı",
  Venezuela: "Venezuelalı",
  Zimbabwe: "Zimbabveli",
}

// By KIM_GROUPS index, after a club's genitive.
const GROUPS = ["kalecisi", "defans oyuncusu", "orta saha oyuncusu", "forveti"]

type Leaders = { goals: number[]; assists: number[]; apps: number[] }

export type BulmacaContext = {
  data: Dataset
  everyone: Dataset
  // Club and squad clues count actual appearances in either competition.
  rosters: Rosters
  bySeason: Map<string, number[]>
  members: Map<number, Set<number>>
  // "club:season" -> stints, completed seasons from BULMACA_FIRST_SEASON.
  squads: Map<string, Stint[]>
  // "club:season" -> players with the most goals, assists, apps; season -> players with the most goals.
  leaders: Map<string, Leaders>
  kings: Map<number, number[]>
  // Players with a stint in the last two seasons of the data.
  active: Set<number>
  keys: Map<number, string[]>
  // Club -> Süper Lig seasons from 2000/01.
  seasons: Map<number, number>
  // Answer -> players in the pool with that answer, how well known they are, and their clues.
  pool: Map<string, Array<{ player: number; fame: number; facts: BulmacaFact[] }>>
  // Answer -> how much grids want it: fame, less the cost of its best clue.
  weights: Map<string, number>
  // Answers with shirt number clues only.
  numbersOnly: Set<string>
}

const squadKey = (club: number, season: number) => `${club}:${season}`

function top(totals: Map<number, number>): number[] {
  const best = Math.max(0, ...totals.values())
  return [...totals].filter(([, value]) => value === best).map(([player]) => player)
}

// Adjective for a player's first nationality; null for Turkish players, dual nationals with Türkiye and countries
// without an adjective.
function nationality(context: BulmacaContext, player: number): string | null {
  const nat = context.data.players.get(player)?.nat ?? context.rosters.players.get(player)?.nat ?? []
  if (nat.length === 0 || nat.includes("Türkiye") || !NATIONALITIES[nat[0]]) return null
  return nat[0]
}

// Players whose nationalities include one with the same adjective.
function sharesNationality(context: BulmacaContext, player: number, nat: string): boolean {
  return (context.rosters.players.get(player)?.nat ?? []).some((other) => NATIONALITIES[other] === NATIONALITIES[nat])
}

function groupOf(context: BulmacaContext, player: number): number {
  return kimGroup(context.rosters.players.get(player)?.pos)
}

function name(context: BulmacaContext, club: number, season: number): string {
  return eraClubName(club, season) ?? clubName(context.data, club)
}

function stintsAt(context: BulmacaContext, player: number, club: number): Appearance[] {
  return (context.rosters.byPlayer.get(player) ?? []).filter((stint) => stint.club === club)
}

// Club names in a two-club clue: as in the answer's last season there.
function pairName(context: BulmacaContext, player: number, club: number): string {
  return name(context, club, Math.max(...stintsAt(context, player, club).map((stint) => stint.season)))
}

export function factText(context: BulmacaContext, fact: BulmacaFact, player: number): string {
  if (fact.kind === "king") return `${seasonLabel(fact.season)} Süper Lig gol kralı`
  if (fact.kind === "pair") {
    const [first, second] = fact.clubs.map((club) => pairName(context, player, club))
    return `${first} ve ${second}${clubSuffixes(second)![1]} oynayan ${NATIONALITIES[fact.nat]}`
  }
  const club = name(context, fact.club, fact.season)
  const [genitive, locative] = clubSuffixes(club)!
  const season = seasonLabel(fact.season)
  if (fact.kind === "number") return `${season} ${club}${genitive} ${fact.number} numarası`
  if (fact.kind === "scorer") return `${season} ${club}${genitive} en golcüsü`
  if (fact.kind === "goals") return `${season} ${club}${locative} ${fact.goals} gol atan`
  if (fact.kind === "assists") return `${season} ${club}${genitive} asist lideri`
  if (fact.kind === "apps") return `${season} ${club}${locative} en çok forma giyen`
  return `${season} ${club}${genitive} ${NATIONALITIES[fact.nat]} ${GROUPS[fact.group]}`
}

// Every player the clue fits, whatever his answer.
export function factMatches(context: BulmacaContext, fact: BulmacaFact): number[] {
  if (fact.kind === "king") return context.kings.get(fact.season) ?? []
  if (fact.kind === "pair") {
    const [a, b] = fact.clubs.map((club) => context.members.get(club) ?? new Set<number>())
    return [...a].filter((player) => b.has(player) && sharesNationality(context, player, fact.nat))
  }
  if (fact.kind === "scorer") return context.leaders.get(squadKey(fact.club, fact.season))?.goals ?? []
  if (fact.kind === "assists") return context.leaders.get(squadKey(fact.club, fact.season))?.assists ?? []
  if (fact.kind === "apps") return context.leaders.get(squadKey(fact.club, fact.season))?.apps ?? []
  const key = squadKey(fact.club, fact.season)
  if (fact.kind === "squad") return (context.bySeason.get(key) ?? []).filter((id) => sharesNationality(context, id, fact.nat))
  const squad = context.squads.get(key) ?? []
  const fits = (stint: Stint) => fact.kind === "number" ? stint.number === fact.number : stint.goals === fact.goals
  return [...new Set(squad.filter(fits).map((stint) => stint.player))]
}

// Problems with a clue for a player and answer; empty when the clue is true and has one answer of its length.
export function factProblems(context: BulmacaContext, fact: BulmacaFact, player: number, answer: string): string[] {
  const problems: string[] = []
  const matches = factMatches(context, fact)
  const own = (context.everyone.byPlayer.get(player) ?? []).filter(
    (stint) => "season" in fact && stint.season === fact.season && (!("club" in fact) || stint.club === fact.club)
  )
  const seasonOk = (stint: Stint) => stint.apps >= BULMACA_SEASON_APPS
  if (!matches.includes(player)) problems.push("does not fit the player")
  if ("season" in fact && (fact.season < BULMACA_FIRST_SEASON || fact.season > BULMACA_LAST_SEASON)) problems.push("season out of range")
  if (fact.kind === "number" || fact.kind === "goals") {
    if (!own.some(seasonOk)) problems.push(`under ${BULMACA_SEASON_APPS} apps that season`)
  }
  if (fact.kind === "goals" && (fact.goals < BULMACA_GOALS || matches.length !== 1)) problems.push("goal count is not his alone")
  if (fact.kind === "number" && fact.number === 1 && groupOf(context, player) !== 0) problems.push("number 1 for an outfield player")
  if (fact.kind === "squad") {
    if (nationality(context, player) !== fact.nat) problems.push("nationality")
    if (groupOf(context, player) !== fact.group) problems.push("position")
    // Others of that nationality may be in the squad, but not in his position group.
    if (matches.some((other) => other !== player && groupOf(context, other) === fact.group)) problems.push("another of that nationality and position")
  }
  if (fact.kind === "scorer" || fact.kind === "assists" || fact.kind === "apps") {
    const total = own.reduce((sum, stint) => sum + stint[fact.kind === "scorer" ? "goals" : fact.kind], 0)
    if (matches.length !== 1 || total < BULMACA_LEADER[fact.kind === "scorer" ? "goals" : fact.kind]) problems.push("no clear leader")
  }
  if (fact.kind === "king" && matches.length !== 1) problems.push("shared top scorer")
  if (fact.kind === "pair") {
    if (fact.clubs[0] >= fact.clubs[1]) problems.push("clubs out of order")
    for (const club of fact.clubs) {
      if (stintsAt(context, player, club).reduce((sum, stint) => sum + stint.apps, 0) < BULMACA_PAIR_APPS) problems.push(`few apps at ${club}`)
    }
    if (nationality(context, player) !== fact.nat) problems.push("nationality")
  }
  const target = foldAnswer(answer)
  const others = new Set(
    matches.flatMap((match) => context.keys.get(match) ?? []).filter((key) => key.length === target.length && key !== target)
  )
  if (others.size > 0) problems.push(`also fits ${[...others].join(", ")}`)
  return problems
}

// Two-club clues can gain answers when a player moves. Skip them while someone who could still make the move is
// playing: a player of the same nationality with a recent stint at either club.
function pairSettled(context: BulmacaContext, fact: Extract<BulmacaFact, { kind: "pair" }>, player: number): boolean {
  return fact.clubs.every((club) =>
    [...(context.members.get(club) ?? [])].every(
      (other) => other === player || !context.active.has(other) || !sharesNationality(context, other, fact.nat)
    )
  )
}

function playerFacts(context: BulmacaContext, player: number, answer: string): BulmacaFact[] {
  const facts: BulmacaFact[] = []
  const stints = (context.everyone.byPlayer.get(player) ?? []).filter(
    (stint) => stint.season >= BULMACA_PLAYERS_FROM && stint.season <= BULMACA_LAST_SEASON
  )
  const nat = nationality(context, player)
  const group = groupOf(context, player)
  for (const stint of stints) {
    const { club, season } = stint
    if (stint.number !== null && stint.apps >= BULMACA_SEASON_APPS) facts.push({ kind: "number", club, season, number: stint.number })
    if (stint.goals >= BULMACA_GOALS && stint.apps >= BULMACA_SEASON_APPS) facts.push({ kind: "goals", club, season, goals: stint.goals })
    facts.push({ kind: "scorer", club, season }, { kind: "assists", club, season }, { kind: "apps", club, season })
  }
  for (const season of new Set(stints.map((stint) => stint.season))) facts.push({ kind: "king", season })
  const appearances = (context.rosters.byPlayer.get(player) ?? []).filter(
    (stint) => stint.season >= BULMACA_PLAYERS_FROM && stint.season <= BULMACA_LAST_SEASON
  )
  if (nat) for (const { club, season } of appearances) facts.push({ kind: "squad", club, season, nat, group })
  const clubs = [...new Set(appearances.map((stint) => stint.club))].sort((a, b) => a - b)
  for (const [index, a] of clubs.entries()) {
    for (const b of clubs.slice(index + 1)) {
      if (!nat) continue
      const fact: BulmacaFact = { kind: "pair", clubs: [a, b], nat }
      if (pairSettled(context, fact, player)) facts.push(fact)
    }
  }
  return facts.filter((fact) => {
    if (factProblems(context, fact, player, answer).length > 0) return false
    const club = "club" in fact ? name(context, fact.club, fact.season) : null
    return !club || clubSuffixes(club) !== null
  })
}

// data: from 2000/01; everyone: every season.
export function bulmacaContext(data: Dataset, everyone: Dataset, rosters: Rosters): BulmacaContext {
  const members = new Map<number, Set<number>>()
  const bySeason = new Map<string, number[]>()
  for (const { club, player, season, apps } of rosters.stints) {
    if (apps < 1) continue
    members.set(club, (members.get(club) ?? new Set()).add(player))
    const key = squadKey(club, season)
    bySeason.set(key, [...(bySeason.get(key) ?? []), player])
  }
  const squads = new Map<string, Stint[]>()
  for (const stint of everyone.stints) {
    if (stint.season < BULMACA_FIRST_SEASON || stint.season > BULMACA_LAST_SEASON) continue
    const key = squadKey(stint.club, stint.season)
    squads.set(key, [...(squads.get(key) ?? []), stint])
  }
  const leaders = new Map<string, Leaders>()
  for (const [key, squad] of squads) {
    const sum = (field: "goals" | "assists" | "apps") => {
      const totals = new Map<number, number>()
      for (const stint of squad) totals.set(stint.player, (totals.get(stint.player) ?? 0) + stint[field])
      return top(totals)
    }
    leaders.set(key, { goals: sum("goals"), assists: sum("assists"), apps: sum("apps") })
  }
  const kings = new Map<number, number[]>()
  for (let season = BULMACA_FIRST_SEASON; season <= BULMACA_LAST_SEASON; season += 1) {
    const totals = new Map<number, number>()
    for (const stint of everyone.stints) {
      if (stint.season === season) totals.set(stint.player, (totals.get(stint.player) ?? 0) + stint.goals)
    }
    kings.set(season, top(totals))
  }
  const latest = Math.max(...everyone.seasons)
  const active = new Set(rosters.stints.filter((stint) => stint.season >= latest - 1).map((stint) => stint.player))
  const keys = new Map<number, string[]>()
  for (const [id, player] of rosters.players) keys.set(id, answerKeys(player.name))

  const seasons = new Map<number, number>()
  for (const key of squads.keys()) {
    const club = Number(key.split(":")[0])
    seasons.set(club, (seasons.get(club) ?? 0) + 1)
  }
  const context: BulmacaContext = { data, everyone, rosters, bySeason, members, squads, leaders, kings, active, keys, seasons, pool: new Map(), weights: new Map(), numbersOnly: new Set() }
  for (const player of [...data.byPlayer.keys()].sort((a, b) => a - b)) {
    const career = everyone.byPlayer.get(player) ?? []
    const sum = (list: Stint[], field: "apps" | "goals") => list.reduce((total, stint) => total + stint[field], 0)
    const apps = sum(career, "apps")
    const answer = bulmacaAnswer(data.players.get(player)?.name ?? "")
    if (apps < BULMACA_MIN_APPS || !answer) continue
    const big = career.filter((stint) => BULMACA_BIG_CLUBS.includes(stint.club))
    const fame = apps + 1.5 * sum(big, "apps") + 2 * sum(career, "goals")
    if (fame < BULMACA_MIN_FAME) continue
    const facts = playerFacts(context, player, answer)
    if (facts.length > 0) context.pool.set(answer, [...(context.pool.get(answer) ?? []), { player, fame, facts }])
  }
  context.pool = new Map([...context.pool].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
  for (const [answer, entries] of context.pool) {
    const weight = (entry: (typeof entries)[number]) =>
      Math.min(2, entry.fame / 250) - 0.5 * Math.max(0, Math.min(...entry.facts.map((fact) => clueCost(context, { ...entry, fact }))))
    context.weights.set(answer, Math.max(...entries.map(weight)))
    if (entries.every((entry) => entry.facts.every((fact) => fact.kind === "number"))) context.numbersOnly.add(answer)
  }
  return context
}

// ---- Grid ----

type Slot = { answer: string; row: number; col: number; across: boolean }

const OFFSET = 32
const STRIDE = 128
const at = (row: number, col: number) => (row + OFFSET) * STRIDE + col + OFFSET

class Layout {
  cells = new Map<number, { letter: string; across: boolean; down: boolean }>()
  slots: Slot[] = []
  crossings = 0
  box = { top: 0, bottom: -1, left: 0, right: -1 }

  // Crossing cells, or -1 when the word cannot go there.
  fit(letters: string[], row: number, col: number, across: boolean): number {
    const [dr, dc] = across ? [0, 1] : [1, 0]
    if (this.cells.has(at(row - dr, col - dc)) || this.cells.has(at(row + dr * letters.length, col + dc * letters.length))) return -1
    let crossings = 0
    for (let index = 0; index < letters.length; index += 1) {
      const r = row + dr * index
      const c = col + dc * index
      const cell = this.cells.get(at(r, c))
      if (cell) {
        if (cell.letter !== letters[index] || (across ? cell.across : cell.down)) return -1
        crossings += 1
      } else if (across ? this.cells.has(at(r - 1, c)) || this.cells.has(at(r + 1, c)) : this.cells.has(at(r, c - 1)) || this.cells.has(at(r, c + 1))) {
        return -1
      }
    }
    if (this.slots.length > 0) {
      const top = Math.min(this.box.top, row)
      const left = Math.min(this.box.left, col)
      const bottom = Math.max(this.box.bottom, row + dr * (letters.length - 1))
      const right = Math.max(this.box.right, col + dc * (letters.length - 1))
      if (bottom - top + 1 > BULMACA_MAX_SIZE || right - left + 1 > BULMACA_MAX_SIZE) return -1
    }
    return crossings
  }

  place(slot: Slot) {
    const letters = [...slot.answer]
    const [dr, dc] = slot.across ? [0, 1] : [1, 0]
    letters.forEach((letter, index) => {
      const key = at(slot.row + dr * index, slot.col + dc * index)
      const cell = this.cells.get(key) ?? { letter, across: false, down: false }
      if (this.cells.has(key)) this.crossings += 1
      cell[slot.across ? "across" : "down"] = true
      this.cells.set(key, cell)
    })
    const end = { row: slot.row + dr * (letters.length - 1), col: slot.col + dc * (letters.length - 1) }
    this.box =
      this.slots.length === 0
        ? { top: slot.row, bottom: end.row, left: slot.col, right: end.col }
        : {
            top: Math.min(this.box.top, slot.row),
            bottom: Math.max(this.box.bottom, end.row),
            left: Math.min(this.box.left, slot.col),
            right: Math.max(this.box.right, end.col),
          }
    this.slots.push(slot)
  }

  get rows() {
    return this.box.bottom - this.box.top + 1
  }

  get cols() {
    return this.box.right - this.box.left + 1
  }
}

// The most answers the grid shares with one earlier day.
function shared(answers: string[], earlier: Array<Set<string>>): number {
  return Math.max(0, ...earlier.map((day) => answers.filter((answer) => day.has(answer)).length))
}

// Lower is better: more crossings and better known answers, then a smaller and squarer box, then even directions.
// More than BULMACA_NUMBER_CLUES answers with shirt number clues only makes a dull day.
function layoutCost(layout: Layout, weight: Map<string, number>, numbersOnly: Set<string>): number {
  const across = layout.slots.filter((slot) => slot.across).length
  const numbers = layout.slots.filter((slot) => numbersOnly.has(slot.answer)).length
  return (
    Math.max(0, numbers - BULMACA_NUMBER_CLUES) * 40 +
    -layout.crossings * 60 -
    layout.slots.reduce((sum, slot) => sum + (weight.get(slot.answer) ?? 0), 0) * 15 +
    layout.rows * layout.cols * 2 +
    Math.abs(layout.rows - layout.cols) * 2 +
    Math.abs(across * 2 - layout.slots.length) * 3
  )
}

type Answer = { text: string; letters: string[]; folded: string; weight: number }

type Candidate = { slot: Slot; answer: Answer; score: number }

// One greedy grid: start from a long word, then keep adding the word that crosses the most letters.
function greedy(answers: Answer[], byLetter: Map<string, Array<[Answer, number]>>, random: () => number): Layout | null {
  const layout = new Layout()
  const long = answers.filter((answer) => answer.letters.length >= 6)
  const first = long[Math.floor(random() * long.length)]
  if (!first) return null
  layout.place({ answer: first.text, row: 0, col: 0, across: random() < 0.5 })
  const used = new Set([first.folded])
  const lengths = new Set([first.letters.length])
  while (layout.slots.length < BULMACA_WORDS) {
    let best: Candidate | null = null
    for (const [key, cell] of layout.cells) {
      if (cell.across && cell.down) continue
      const across = !cell.across
      const row = Math.floor(key / STRIDE) - OFFSET
      const col = (key % STRIDE) - OFFSET
      for (const [answer, index] of byLetter.get(cell.letter) ?? []) {
        if (used.has(answer.folded)) continue
        const slot = across ? { answer: answer.text, row, col: col - index, across } : { answer: answer.text, row: row - index, col, across }
        const crossings = layout.fit(answer.letters, slot.row, slot.col, slot.across)
        if (crossings < 1) continue
        const score = crossings * 3 + (lengths.has(answer.letters.length) ? 0 : 0.6) + answer.weight + random() * 1.5
        if (!best || score > best.score) best = { slot, answer, score }
      }
    }
    if (!best) return null
    layout.place(best.slot)
    used.add(best.answer.folded)
    lengths.add(best.answer.letters.length)
  }
  return layout
}

export function layoutProblems(rows: number, cols: number, words: Array<Pick<BulmacaWord, "row" | "col" | "dir" | "answer">>): string[] {
  const problems: string[] = []
  if (words.length !== BULMACA_WORDS) problems.push(`${words.length} words`)
  if (rows > BULMACA_MAX_SIZE || cols > BULMACA_MAX_SIZE) problems.push(`${rows}x${cols} grid`)
  const puzzle: BulmacaPuzzle = { rows, cols, words: words.map((word) => ({ ...word, clue: "", player: 0, name: "" })) }
  const grid = new Map<number, string>()
  for (const word of puzzle.words) {
    const letters = [...word.answer]
    if (letters.length < BULMACA_MIN_LENGTH || letters.length > BULMACA_MAX_LENGTH) problems.push(`${word.answer} length`)
    if (letters.some((letter) => !TURKISH_CAPITALS.test(letter))) problems.push(`${word.answer} letters`)
    const end = word.dir === "across" ? word.col + letters.length - 1 : word.row + letters.length - 1
    if (word.row < 0 || word.col < 0 || (word.dir === "across" ? end >= cols || word.row >= rows : end >= rows || word.col >= cols)) {
      problems.push(`${word.answer} is off the grid`)
      return problems
    }
    wordCells(puzzle, word).forEach((cell, index) => {
      if (grid.has(cell) && grid.get(cell) !== letters[index]) problems.push(`${word.answer} clashes at ${cell}`)
      grid.set(cell, letters[index])
    })
  }
  const folded = words.map((word) => foldAnswer(word.answer))
  if (new Set(folded).size !== folded.length) problems.push("an answer repeats")
  if (new Set(words.map((word) => [...word.answer].length)).size < BULMACA_MIN_LENGTHS) problems.push("too few word lengths")
  // Every run of two or more letters is a word, and every word is a whole run.
  const runs = new Set<string>()
  for (const across of [true, false]) {
    for (let line = 0; line < (across ? rows : cols); line += 1) {
      let start = -1
      for (let step = 0; step <= (across ? cols : rows); step += 1) {
        const cell = across ? line * cols + step : step * cols + line
        const filled = step < (across ? cols : rows) && grid.has(cell)
        if (filled && start < 0) start = step
        if (!filled && start >= 0) {
          if (step - start >= 2) runs.add(across ? `across:${line}:${start}:${step - start}` : `down:${start}:${line}:${step - start}`)
          start = -1
        }
      }
    }
  }
  const placed = new Set(words.map((word) => `${word.dir}:${word.row}:${word.col}:${[...word.answer].length}`))
  for (const run of runs) if (!placed.has(run)) problems.push(`stray letters ${run}`)
  for (const word of placed) if (!runs.has(word)) problems.push(`${word} touches another word`)
  const cells = bulmacaCells(puzzle)
  const crossings = [...cells.values()].filter((cell) => cell.across !== undefined && cell.down !== undefined).length
  if (crossings < BULMACA_MIN_CROSSINGS) problems.push(`${crossings} crossings`)
  // Connected, through crossing cells.
  const seen = new Set([0])
  for (let changed = true; changed; ) {
    changed = false
    for (const cell of cells.values()) {
      if (cell.across === undefined || cell.down === undefined) continue
      if (seen.has(cell.across) !== seen.has(cell.down)) {
        seen.add(cell.across).add(cell.down)
        changed = true
      }
    }
  }
  if (seen.size !== words.length) problems.push("not connected")
  // The grid is trimmed to the words.
  const used = [...grid.keys()]
  if (!used.some((cell) => cell < cols) || !used.some((cell) => cell % cols === 0)) problems.push("grid has an empty edge")
  if (!used.some((cell) => cell >= (rows - 1) * cols) || !used.some((cell) => cell % cols === cols - 1)) problems.push("grid has an empty edge")
  return problems
}

// Answers, folded, used in the BULMACA_REPEAT_DAYS days before dateKey, how often each was used before it, each
// earlier day's answers, and every clue used before it.
function history(dateKey: string, days: Record<string, BulmacaEntry>) {
  const blocked = new Set<string>()
  const uses = new Map<string, number>()
  const earlier: Array<Set<string>> = []
  const facts = new Set<string>()
  for (const [key, entry] of Object.entries(days)) {
    if (key >= dateKey) continue
    earlier.push(new Set(entry.words.map((word) => foldAnswer(word.answer))))
    for (const word of entry.words) {
      const folded = foldAnswer(word.answer)
      if (key >= addDays(dateKey, -BULMACA_REPEAT_DAYS)) blocked.add(folded)
      uses.set(folded, (uses.get(folded) ?? 0) + 1)
      facts.add(JSON.stringify(word.fact))
    }
  }
  return { blocked, uses, earlier, facts }
}

function bulmacaLayout(context: BulmacaContext, dateKey: string, days: Record<string, BulmacaEntry>): Layout {
  const random = seededRandom(`bulmaca:${dateKey}`)
  const { blocked, uses, earlier } = history(dateKey, days)
  // Better known answers with better clues first, less used ones first.
  const answers: Answer[] = [...context.pool]
    .filter(([text]) => !blocked.has(foldAnswer(text)))
    .map(([text]) => ({
      text,
      letters: [...text],
      folded: foldAnswer(text),
      weight: (context.weights.get(text) ?? 0) - (uses.get(foldAnswer(text)) ?? 0) * BULMACA_USE_COST,
    }))
  const byLetter = new Map<string, Array<[Answer, number]>>()
  for (const answer of answers) {
    answer.letters.forEach((letter, index) => byLetter.set(letter, [...(byLetter.get(letter) ?? []), [answer, index]]))
  }
  const weight = new Map(answers.map((answer) => [answer.text, answer.weight]))
  let best: Layout | null = null
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    const layout = greedy(answers, byLetter, random)
    if (!layout || layout.crossings < BULMACA_MIN_CROSSINGS) continue
    if (new Set(layout.slots.map((slot) => [...slot.answer].length)).size < BULMACA_MIN_LENGTHS) continue
    if (shared(layout.slots.map((slot) => foldAnswer(slot.answer)), earlier) > BULMACA_SHARED) continue
    const cost = (option: Layout) => layoutCost(option, weight, context.numbersOnly)
    if (!best || cost(layout) < cost(best)) best = layout
  }
  if (!best) throw new Error(`bulmaca: no grid for ${dateKey}`)
  return best
}

const KIND_ORDER: BulmacaKind[] = ["number", "scorer", "goals", "squad", "king", "assists", "apps", "pair"]

const factClubs = (fact: BulmacaFact): number[] => (fact.kind === "pair" ? fact.clubs : "club" in fact ? [fact.club] : [])

// Lower for big clubs, higher for clubs with few Süper Lig seasons.
function clubCost(context: BulmacaContext, club: number): number {
  if (BULMACA_BIG_CLUBS.includes(club)) return -0.5
  return (context.seasons.get(club) ?? 0) < BULMACA_SMALL_CLUB_SEASONS ? 1.5 : 0
}

// A shirt number or squad clue from a season the player was not a regular.
function minorSeason(context: BulmacaContext, player: number, fact: BulmacaFact): boolean {
  if (fact.kind !== "number" && fact.kind !== "squad") return false
  const apps = stintsAt(context, player, fact.club)
    .filter((stint) => stint.season === fact.season)
    .reduce((sum, stint) => sum + stint.apps, 0)
  return apps < 20
}

type Choice = { player: number; fame: number; fact: BulmacaFact }

// The part of a clue's cost that does not depend on the rest of the day.
function clueCost(context: BulmacaContext, { player, fame, fact }: Choice): number {
  const list = factClubs(fact)
  return (
    list.reduce((sum, club) => sum + clubCost(context, club) / list.length, 0) +
    (factMatches(context, fact).length > 1 ? 1 : 0) +
    (minorSeason(context, player, fact) ? 0.75 : 0) -
    Math.min(1, fame / 500) +
    KIND_ORDER.indexOf(fact.kind) * 0.15
  )
}

// Picks a player and a clue for each answer: kinds and clubs spread out, facts not used on earlier days first,
// better known players, big clubs and the player's main seasons first, clues with a single match first, two-club
// clues last.
function pickClues(context: BulmacaContext, slots: Slot[], facts: Set<string>, random: () => number): Choice[] {
  const kinds = new Map<BulmacaKind, number>()
  const clubs = new Map<number, number>()
  const picks = new Array<Choice>(slots.length)
  const order = slots
    .map((slot, index) => ({
      index,
      options: context.pool.get(slot.answer)!.flatMap((entry) => entry.facts.map((fact) => ({ player: entry.player, fame: entry.fame, fact }))),
    }))
    .sort((a, b) => a.options.length - b.options.length || a.index - b.index)
  for (const { index, options } of order) {
    const cost = (choice: Choice) =>
      clueCost(context, choice) +
      (kinds.get(choice.fact.kind) ?? 0) ** 2 * 2 +
      factClubs(choice.fact).reduce((sum, club) => sum + (clubs.get(club) ?? 0) * 1.5, 0) +
      (facts.has(JSON.stringify(choice.fact)) ? 4 : 0) +
      random()
    const best = options.map((option) => ({ option, cost: cost(option) })).reduce((a, b) => (b.cost < a.cost ? b : a)).option
    picks[index] = best
    kinds.set(best.fact.kind, (kinds.get(best.fact.kind) ?? 0) + 1)
    for (const club of factClubs(best.fact)) clubs.set(club, (clubs.get(club) ?? 0) + 1)
  }
  return picks
}

// Words in clue order: by first cell, across before down.
function sortWords<T extends Pick<BulmacaWord, "row" | "col" | "dir">>(list: T[]): T[] {
  return [...list].sort((a, b) => a.row - b.row || a.col - b.col || (a.dir === "across" ? -1 : 1))
}

export function generateBulmaca(context: BulmacaContext, dateKey: string, days: Record<string, BulmacaEntry>): BulmacaEntry {
  const layout = bulmacaLayout(context, dateKey, days)
  const random = seededRandom(`bulmaca:clues:${dateKey}`)
  const picks = pickClues(context, layout.slots, history(dateKey, days).facts, random)
  const words = layout.slots.map(
    (slot, index): BulmacaEntryWord => ({
      row: slot.row - layout.box.top,
      col: slot.col - layout.box.left,
      dir: slot.across ? "across" : "down",
      answer: slot.answer,
      clue: factText(context, picks[index].fact, picks[index].player),
      player: picks[index].player,
      name: context.data.players.get(picks[index].player)?.name ?? "",
      fact: picks[index].fact,
    })
  )
  return { rows: layout.rows, cols: layout.cols, words: sortWords(words) }
}

// Problems with a day; empty when valid. The grid and repeats are always checked; fresh: also check each clue
// against the data.
export function bulmacaCheck(
  context: BulmacaContext,
  dateKey: string,
  entry: BulmacaEntry,
  days: Record<string, BulmacaEntry>,
  fresh: boolean
): string[] {
  const problems = layoutProblems(entry.rows, entry.cols, entry.words)
  if (JSON.stringify(sortWords(entry.words)) !== JSON.stringify(entry.words)) problems.push("words are not in clue order")
  const { blocked, earlier } = history(dateKey, days)
  for (const word of entry.words) {
    if (blocked.has(foldAnswer(word.answer))) problems.push(`${word.answer} was used in the last ${BULMACA_REPEAT_DAYS} days`)
  }
  const most = shared(entry.words.map((word) => foldAnswer(word.answer)), earlier)
  if (most > BULMACA_SHARED) problems.push(`${most} answers repeat an earlier day`)
  if (!fresh) return problems
  for (const word of entry.words) {
    const player = context.everyone.players.get(word.player)
    if (!player) {
      problems.push(`${word.answer}: unknown player ${word.player}`)
      continue
    }
    if (player.name !== word.name) problems.push(`${word.answer}: name is now ${player.name}`)
    if (bulmacaAnswer(player.name) !== word.answer) problems.push(`${word.answer}: ${player.name} gives ${bulmacaAnswer(player.name)}`)
    const text = factText(context, word.fact, word.player)
    if (text !== word.clue) problems.push(`${word.answer}: clue is now "${text}"`)
    for (const problem of factProblems(context, word.fact, word.player, word.answer)) problems.push(`${word.answer} "${word.clue}": ${problem}`)
  }
  return problems
}

// The published puzzle: without the facts.
export function bulmacaFresh(entry: BulmacaEntry): BulmacaPuzzle {
  return {
    rows: entry.rows,
    cols: entry.cols,
    words: entry.words.map(({ row, col, dir, answer, clue, player, name }) => ({ row, col, dir, answer, clue, player, name })),
  }
}
