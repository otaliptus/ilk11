import type { HangisiPuzzle, HangisiRound, HangisiSide, KariyerGap, KariyerPuzzle, KariyerRow } from "@/lib/games/types"
import { seededRandom, shuffle } from "@/lib/games/rng"
import { eraClubName } from "@/lib/games/club-names"
import { type Dataset, type Rosters, type Stint, GAMES_FROM, clubName, seasonLabel, totals } from "./dataset"
import { countryLabel, positionLabel } from "./labels"

const BIG_FOUR = [141, 36, 114, 449]

function pickWeighted<T>(items: T[], weight: (item: T) => number, random: () => number): T {
  const total = items.reduce((sum, item) => sum + weight(item), 0)
  let target = random() * total
  for (const item of items) {
    target -= weight(item)
    if (target <= 0) return item
  }
  return items[items.length - 1]
}

// ---- Kesişim ----

export type KesisimEntry = { rows: number[]; cols: number[] }

export const KESISIM_MIN_ANSWERS = 4

// The same appearances define Kesişim answers and Süper Lig Düello rosters.
type ClubMembers = Map<number, Map<number, number>>

export function clubMembers(data: Rosters): ClubMembers {
  const members: ClubMembers = new Map()
  for (const { club, player, apps } of data.stints) {
    if (apps < 1) continue
    const players = members.get(club) ?? new Map<number, number>()
    players.set(player, (players.get(player) ?? 0) + apps)
    members.set(club, players)
  }
  return members
}

export function kesisimAnswers(members: ClubMembers, entry: KesisimEntry): number[][] {
  const answers: number[][] = []
  for (const row of entry.rows) {
    const players = [...(members.get(row)?.keys() ?? [])]
    for (const col of entry.cols) {
      const other = members.get(col)
      answers.push(players.filter((player) => other?.has(player)).sort((x, y) => x - y))
    }
  }
  return answers
}

export function generateKesisim(data: Dataset, dateKey: string, recent: KesisimEntry[]): KesisimEntry {
  const random = seededRandom(`kesisim:${dateKey}`)
  const members = clubMembers(data)
  const seasonsByClub = new Map<number, Set<number>>()
  for (const stint of data.stints) {
    const set = seasonsByClub.get(stint.club) ?? new Set<number>()
    set.add(stint.season)
    seasonsByClub.set(stint.club, set)
  }
  const eligible = [...seasonsByClub].filter(([, seasons]) => seasons.size >= 6).map(([club]) => club)
  const recentSets = new Set(recent.map((entry) => [...entry.rows, ...entry.cols].sort().join("-")))

  for (let attempt = 0; attempt < 50_000; attempt += 1) {
    const big = shuffle(BIG_FOUR, random).slice(0, 1 + Math.floor(random() * 3))
    // Weighted shuffle: clubs with more Süper Lig seasons come up more often.
    const others = eligible
      .filter((club) => !BIG_FOUR.includes(club))
      .map((club) => ({ club, order: -Math.log(1 - random()) / (seasonsByClub.get(club)?.size ?? 1) }))
      .sort((a, b) => a.order - b.order)
      .slice(0, 6 - big.length)
      .map(({ club }) => club)
    const clubs = shuffle([...big, ...others], random)
    const entry = { rows: clubs.slice(0, 3), cols: clubs.slice(3) }
    if (recentSets.has([...clubs].sort().join("-"))) continue
    if (kesisimAnswers(members, entry).every((cell) => cell.length >= KESISIM_MIN_ANSWERS)) return entry
  }
  throw new Error(`kesisim: no grid for ${dateKey}`)
}

// ---- Kariyer ----

function careerRows(data: Dataset, stints: Stint[]): KariyerRow[] | null {
  const seasons = [...new Set(stints.map((stint) => stint.season))].sort((a, b) => a - b)
  const ordered: Stint[] = []
  for (let index = 0; index < seasons.length; index += 1) {
    const inSeason = stints.filter((stint) => stint.season === seasons[index])
    if (inSeason.length > 2) return null
    if (inSeason.length === 2) {
      // Order within a season is unknown; resolve it from the neighbouring seasons.
      const [x, y] = inSeason
      const previous = seasons[index - 1] === seasons[index] - 1 ? ordered.at(-1)?.club : undefined
      const nextSeason = stints.filter((stint) => stint.season === seasons[index] + 1)
      const next = nextSeason.length === 1 ? nextSeason[0].club : undefined
      if (previous === x.club || next === y.club) ordered.push(x, y)
      else if (previous === y.club || next === x.club) ordered.push(y, x)
      else return null
    } else {
      ordered.push(inSeason[0])
    }
  }

  const rows: KariyerRow[] = []
  let lastSeason = -1
  for (const stint of ordered) {
    const row = rows.at(-1)
    // The name the club had that season: Osmanlıspor 2015/16–2017/18, Ankaraspor before.
    const club = eraClubName(stint.club, stint.season) ?? clubName(data, stint.club)
    if (row && row.club === club && stint.season <= lastSeason + 1) {
      row.to = stint.season + 1
      row.apps += stint.apps
      row.goals += stint.goals
    } else {
      rows.push({ from: stint.season, to: stint.season + 1, club, apps: stint.apps, goals: stint.goals })
    }
    lastSeason = stint.season
  }
  return rows
}

export type CareerMove = { date: string; club: number; name: string; turkish: boolean; special: boolean }
export type CareerInjury = { from: string; until: string }
export type Career = { moves: CareerMove[]; injuries?: CareerInjury[] }

const YOUTH = /\b(U\d{2}|Yth\.?|Youth|Jgd\.?|II|B)$/i

// Where the player was on a given date, from Transfermarkt's transfer history.
function clubAt(career: Career, date: string): CareerMove | null {
  let found: CareerMove | null = null
  for (const move of career.moves) if (move.date <= date) found = move
  return found
}

function injuredDays(career: Career, season: number): number {
  const start = Date.parse(`${season}-07-01`)
  const end = Date.parse(`${season + 1}-06-30`)
  let days = 0
  for (const injury of career.injuries ?? []) {
    const from = Math.max(start, Date.parse(injury.from))
    const until = Math.min(end, Date.parse(injury.until || `${season + 1}-06-30`))
    if (until > from) days += (until - from) / 86_400_000
  }
  return days
}

function careerBreaks(rows: KariyerRow[]) {
  const breaks: Array<{ from: number; to: number }> = []
  let covered = rows[0]?.from ?? 0
  for (const row of rows) {
    if (row.from > covered) breaks.push({ from: covered, to: row.from })
    covered = Math.max(covered, row.to)
  }
  return breaks
}

// Refresh the whole career, preserving researched reasons for gaps that still exist.
export function kariyerFresh(data: Dataset, puzzle: KariyerPuzzle): KariyerPuzzle {
  const stints = data.byPlayer.get(puzzle.player)
  if (!stints?.length) throw new Error(`No Süper Lig appearances for ${puzzle.name}`)
  const rows = careerRows(data, stints)
  if (!rows) throw new Error(`Cannot order the full career of ${puzzle.name}`)
  const gaps = careerBreaks(rows).map(({ from, to }) =>
    puzzle.gaps?.find((gap) => gap.from === from && gap.to === to) ?? { from, to, reason: "Süper Lig maçı yok" }
  )
  return { ...puzzle, rows, gaps }
}

export type GapNeed = "injuries"

// Seasons with no Süper Lig appearance between two rows, labelled from the transfer history.
// Returns "injuries" when a gap was spent at a Süper Lig club and the injury history is needed.
export function kariyerGaps(rows: KariyerRow[], career: Career, leagueClubs: Map<number, Set<number>>): KariyerGap[] | GapNeed {
  const gaps: KariyerGap[] = []
  for (const { from, to } of careerBreaks(rows)) {
    const reasons: string[] = []
    const counts = new Map<string, number>()
    for (let season = from; season < to; season += 1) {
      for (const date of [`${season}-10-01`, `${season + 1}-03-01`]) {
        const move = clubAt(career, date)
        if (!move) continue
        let reason = "Alt lig"
        if (move.special) reason = /retired/i.test(move.name) ? "Emekli" : "Takımsız"
        else if (!move.turkish) reason = "Yurt dışı"
        else if (leagueClubs.get(season)?.has(move.club) || YOUTH.test(move.name)) {
          if (!career.injuries) return "injuries"
          reason = injuredDays(career, season) >= 120 ? "Sakat" : "Forma giymedi"
        }
        if (!reasons.includes(reason)) reasons.push(reason)
        counts.set(reason, (counts.get(reason) ?? 0) + 1)
      }
    }
    // The reason that covers most of the gap; several when they cover it equally.
    const most = Math.max(0, ...counts.values())
    const reason = reasons.filter((entry) => counts.get(entry) === most).join(" · ")
    gaps.push({ from, to, reason: reason || "Süper Lig maçı yok" })
  }
  return gaps
}

export function kariyerPuzzle(data: Dataset, playerId: number): KariyerPuzzle | null {
  const player = data.players.get(playerId)
  const stints = data.byPlayer.get(playerId)
  if (!player || !stints) return null
  const rows = careerRows(data, stints)
  if (!rows) return null
  return {
    player: playerId,
    name: player.name,
    rows,
    position: positionLabel(player.pos),
    nationality: player.nat.map(countryLabel).join(", "),
  }
}

export function kariyerCandidates(data: Dataset, current: number, everyone: Dataset = data): number[] {
  const candidates: number[] = []
  for (const [player, stints] of data.byPlayer) {
    const seasons = stints.map((stint) => stint.season)
    if (Math.min(...seasons) <= data.seasons[0] || Math.max(...seasons) >= current) continue
    if (new Set(stints.map((stint) => stint.club)).size < 2) continue
    if (totals(stints).apps < 80) continue
    const puzzle = kariyerPuzzle(everyone, player)
    if (!puzzle || puzzle.rows.length < 2 || puzzle.rows.length > 8) continue
    candidates.push(player)
  }
  return candidates.sort((a, b) => a - b)
}

export function generateKariyer(
  data: Dataset,
  dateKey: string,
  candidates: number[],
  used: Set<number>
): KariyerPuzzle {
  const random = seededRandom(`kariyer:${dateKey}`)
  const open = candidates.filter((player) => !used.has(player))
  if (open.length === 0) throw new Error(`kariyer: no candidates for ${dateKey}`)
  const player = pickWeighted(open, (id) => Math.sqrt(totals(data.byPlayer.get(id) ?? []).apps), random)
  return kariyerPuzzle(data, player) as KariyerPuzzle
}

// ---- Hangisi ----

type HangisiItem = { player: number; value: number; detail: string; key: string }

export type HangisiPools = {
  seasonGoals: Map<number, HangisiItem[]>
  careerGoals: HangisiItem[]
  careerApps: HangisiItem[]
}

const CAREER_GOALS = "Süper Lig'de toplam gol"
const CAREER_APPS = "Süper Lig'de toplam maç"

// Keep the pairings and season questions frozen. Recalculate both sides of career questions together.
export function hangisiFresh(data: Dataset, puzzle: HangisiPuzzle): HangisiPuzzle {
  const rounds = puzzle.rounds.map((round) => {
    const stat = round.metric === CAREER_GOALS ? "goals" : round.metric === CAREER_APPS ? "apps" : null
    if (!stat) return round
    const refresh = (side: HangisiSide) => {
      const stints = data.byPlayer.get(side.player)
      if (!stints) throw new Error(`No Süper Lig appearances for ${side.name}`)
      return { ...side, value: totals(stints)[stat] }
    }
    return { ...round, a: refresh(round.a), b: refresh(round.b) }
  })
  return { rounds }
}

export function hangisiPools(data: Dataset, current: number): HangisiPools {
  const seasonGoals = new Map<number, HangisiItem[]>()
  const careerGoals: HangisiItem[] = []
  const careerApps: HangisiItem[] = []

  for (const [player, all] of data.byPlayer) {
    const stints = all.filter((stint) => stint.season >= GAMES_FROM)
    if (stints.length === 0) continue
    const bySeason = new Map<number, Stint[]>()
    for (const stint of stints) bySeason.set(stint.season, [...(bySeason.get(stint.season) ?? []), stint])
    for (const [season, list] of bySeason) {
      if (season >= current) continue
      const goals = list.reduce((sum, stint) => sum + stint.goals, 0)
      if (goals < 5) continue
      const items = seasonGoals.get(season) ?? []
      items.push({
        player,
        value: goals,
        detail: "",
        key: `s${season}`,
      })
      seasonGoals.set(season, items)
    }

    const seasons = stints.map((stint) => stint.season)
    if (Math.min(...seasons) <= GAMES_FROM || Math.max(...seasons) >= current) continue
    const sum = totals(all)
    const detail = ""
    if (sum.goals >= 15) careerGoals.push({ player, value: sum.goals, detail, key: "goals" })
    if (sum.apps >= 100) careerApps.push({ player, value: sum.apps, detail, key: "apps" })
  }
  return { seasonGoals, careerGoals, careerApps }
}

function side(data: Dataset, item: HangisiItem): HangisiSide {
  return { player: item.player, name: data.players.get(item.player)?.name ?? String(item.player), detail: item.detail, value: item.value }
}

function pickPair(
  items: HangisiItem[],
  random: () => number,
  usedPlayers: Set<number>
): [HangisiItem, HangisiItem] | null {
  const open = items.filter((item) => !usedPlayers.has(item.player))
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const a = pickWeighted(open, (item) => item.value, random)
    const options = open.filter(
      (item) =>
        item.player !== a.player &&
        item.value !== a.value &&
        Math.max(item.value, a.value) / Math.min(item.value, a.value) <= 1.8
    )
    if (options.length === 0) continue
    const b = options[Math.floor(random() * options.length)]
    return random() < 0.5 ? [a, b] : [b, a]
  }
  return null
}

export function generateHangisi(data: Dataset, dateKey: string, pools: HangisiPools): HangisiRound[] {
  const random = seededRandom(`hangisi:${dateKey}`)
  const usedPlayers = new Set<number>()
  const kinds = shuffle(["season", "season", "season", "season", "goals", "goals", "goals", "apps", "apps", "apps"], random)
  const seasons = [...pools.seasonGoals.keys()].filter((season) => (pools.seasonGoals.get(season)?.length ?? 0) >= 20)
  const rounds: HangisiRound[] = []

  for (const kind of kinds) {
    let metric = ""
    let pair: [HangisiItem, HangisiItem] | null = null
    for (let attempt = 0; attempt < 50 && !pair; attempt += 1) {
      if (kind === "season") {
        const season = seasons[Math.floor(random() * seasons.length)]
        metric = `${seasonLabel(season)} sezonu Süper Lig golü`
        pair = pickPair(pools.seasonGoals.get(season) ?? [], random, usedPlayers)
      } else if (kind === "goals") {
        metric = CAREER_GOALS
        pair = pickPair(pools.careerGoals, random, usedPlayers)
      } else {
        metric = CAREER_APPS
        pair = pickPair(pools.careerApps, random, usedPlayers)
      }
    }
    if (!pair) throw new Error(`hangisi: no pair for ${dateKey}`)
    usedPlayers.add(pair[0].player)
    usedPlayers.add(pair[1].player)
    rounds.push({ metric, a: side(data, pair[0]), b: side(data, pair[1]) })
  }
  return rounds
}
