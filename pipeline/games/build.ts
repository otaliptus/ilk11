// Writes public/data/games/** and public/data/home/** from the committed schedules.
// Fails when a schedule ends within MIN_DAYS_AHEAD days or a puzzle is invalid.
// Usage: npx tsx pipeline/games/build.ts

import fs from "node:fs"
import path from "node:path"
import { ILK10_QUESTIONS } from "@/data/ilk10-questions"
import { getTurkeyDateKey } from "@/lib/date"
import { ILK10_DATE_INSERTIONS, ILK10_DATE_OVERRIDES, getLiveIlk10QuestionsForDate, pickDailyIlk10Question } from "@/lib/ilk10"
import { DUELLO_AVRUPA_DIR, type DuelloData, type DuelloUlkeData } from "@/lib/games/duello"
import { flagCode } from "@/lib/games/flags"
import { HOCA_REGIONS } from "@/lib/games/hoca"
import type {
  AlfabePuzzle,
  DailyPuzzle,
  FazlalikPuzzle,
  HangisiPuzzle,
  HedefPuzzle,
  HocaEntry,
  KacPuzzle,
  KariyerPuzzle,
  KimPuzzle,
  KopruPuzzle,
  NewGameKey,
} from "@/lib/games/types"
import { bothClubNames } from "@/lib/games/club-names"
import { alfabeCheck, alfabeContext, alfabeFresh } from "./alfabe"
import { avrupaDuello, avrupaDuelloShards, avrupaInfixShards, avrupaPlayerShards, avrupaPlayers, avrupaTeams, loadEurope, withSuperligAppearances } from "./avrupa"
import { type BulmacaEntry, bulmacaCheck, bulmacaContext, bulmacaFresh } from "./bulmaca"
import { clubName, loadDataset, nationIndex, playerIndex, withCup } from "./dataset"
import { fazlalikCheck, fazlalikContext, fazlalikFresh } from "./fazlalik"
import { KESISIM_MIN_ANSWERS, type KesisimEntry, clubMembers, hangisiFresh, kariyerFresh, kesisimAnswers } from "./generate"
import { hedefCheck, hedefContext, hedefFresh } from "./hedef"
import { coachIndex, createHocaResolver, readCoaches, readLineups, teamIndex } from "./hoca"
import { kacFresh, kacPool, readKacSources } from "./kac"
import { kimCheck, kimContext, kimPlayers, kimPlayerShards, kimPuzzle } from "./kim"
import { kopruCheck, kopruFresh, kopruGraph, kopruSquads } from "./kopru"
import { playerRanking, rankPlayerShard } from "./player-ranking"
import { addDays, dayNumber, readSchedule, type Schedule } from "./schedule-file"

const MIN_DAYS_AHEAD = 30
const HOME_DAYS = 400
const PUBLIC = path.resolve(__dirname, "../../public/data")

const today = getTurkeyDateKey(new Date())
const firstDate = addDays(today, -2)
const data = loadDataset()
const allSeasons = loadDataset(0)
const rosters = withCup(allSeasons)
const members = clubMembers(rosters)
const errors: string[] = []

function writeJson(file: string, value: unknown) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(value))
}

function load<T>(game: NewGameKey): Schedule<T> {
  const schedule = readSchedule<T>(game)
  if (!schedule) throw new Error(`missing schedule: ${game}`)
  const last = Object.keys(schedule.days).sort().at(-1) ?? schedule.start
  if (last < addDays(today, MIN_DAYS_AHEAD)) {
    errors.push(`${game}: schedule ends ${last}; run npm run games:schedule -- --until <date>`)
  }
  return schedule
}

function emit<T, P>(game: NewGameKey, schedule: Schedule<T>, toPuzzle: (entry: T, dateKey: string) => P) {
  fs.rmSync(path.join(PUBLIC, "games", game), { recursive: true, force: true })
  let written = 0
  for (const [dateKey, entry] of Object.entries(schedule.days)) {
    if (dateKey < firstDate) continue
    const daily = { game, dateKey, number: dayNumber(schedule.start, dateKey), puzzle: toPuzzle(entry, dateKey) }
    writeJson(path.join(PUBLIC, "games", game, `${dateKey}.json`), daily as DailyPuzzle<NewGameKey>)
    written += 1
  }
  console.log(`[games] ${game}: ${written} days`)
}

emit("kesisim", load<KesisimEntry>("kesisim"), (entry, dateKey) => {
  const answers = kesisimAnswers(members, entry)
  answers.forEach((cell, index) => {
    if (cell.length < KESISIM_MIN_ANSWERS) errors.push(`kesisim ${dateKey}: cell ${index} has ${cell.length} answers`)
  })
  const ref = (id: number) => ({ id, name: bothClubNames(id, clubName(data, id)) })
  return { rows: entry.rows.map(ref), cols: entry.cols.map(ref), answers }
})

emit("kariyer", load<KariyerPuzzle>("kariyer"), (entry, dateKey) => {
  if (!data.players.has(entry.player)) errors.push(`kariyer ${dateKey}: unknown player ${entry.player}`)
  if (dateKey >= today && !entry.gaps) errors.push(`kariyer ${dateKey}: no gaps; run npm run games:kariyer-gaps`)
  return kariyerFresh(allSeasons, entry)
})

emit("hangisi", load<HangisiPuzzle>("hangisi"), (entry, dateKey) => {
  const puzzle = hangisiFresh(allSeasons, entry)
  puzzle.rounds.forEach((round, index) => {
    if (round.a.value === round.b.value) errors.push(`hangisi ${dateKey}: round ${index} is a tie`)
    if (round.a.player === round.b.player) errors.push(`hangisi ${dateKey}: round ${index} repeats a player`)
  })
  return puzzle
})

const coaches = coachIndex(data, readCoaches(), today)
const coachIds = new Set(coaches.map(([id]) => id))
const teams = teamIndex(allSeasons)
const teamIds = new Set(teams.map(([id]) => id))

const resolveHoca = createHocaResolver(data, readLineups())
emit("hoca", load<HocaEntry>("hoca"), (entry, dateKey) => {
  const rows = entry.formation.split("-").map(Number)
  if (entry.players.length !== 11 || rows.reduce((sum, count) => sum + count, 1) !== 11) {
    errors.push(`hoca ${dateKey}: lineup does not fit ${entry.formation}`)
  }
  for (const player of entry.players) {
    if (!flagCode(player.country)) errors.push(`hoca ${dateKey}: no flag for ${player.country}`)
  }
  if (!coachIds.has(entry.coach.id)) errors.push(`hoca ${dateKey}: coach ${entry.coach.id} not in index`)
  if (!HOCA_REGIONS[entry.team.id]) errors.push(`hoca ${dateKey}: no region for ${entry.team.name}`)
  if (!teamIds.has(entry.team.id) || !teamIds.has(entry.opponent.id)) errors.push(`hoca ${dateKey}: unknown team`)
  return resolveHoca(entry)
})

// Upcoming answers must still match the data.
const kacQuestions = new Map(kacPool(readKacSources(today)).map((question) => [question.id, question]))
const kacUsed = new Set<string>()
emit("kac", load<KacPuzzle>("kac"), (entry, dateKey) => {
  if (entry.questions.length !== 5) errors.push(`kac ${dateKey}: ${entry.questions.length} questions`)
  const questions = entry.questions.map((question) => kacFresh(kacQuestions, question))
  for (const question of questions) {
    if (kacUsed.has(question.id)) errors.push(`kac ${dateKey}: ${question.id} repeats`)
    kacUsed.add(question.id)
    const fresh = kacQuestions.get(question.id)
    if (dateKey >= today && (fresh?.answer !== question.answer || fresh.text !== question.text)) {
      errors.push(`kac ${dateKey}: ${question.id} is now ${fresh ? `${fresh.answer} · ${fresh.text}` : "gone"}`)
    }
  }
  return { questions }
})

writeJson(path.join(PUBLIC, "games", "coaches.json"), coaches)
writeJson(path.join(PUBLIC, "games", "teams.json"), teams)
console.log(`[games] coaches: ${coaches.length}, teams: ${teams.length}`)

const duello: DuelloData = { clubs: {} }
for (const [club, players] of members) duello.clubs[club] = [...players]
for (const id of teamIds) if (!duello.clubs[id]) errors.push(`duello: team ${id} has no players`)
writeJson(path.join(PUBLIC, "games", "duello.json"), duello)

const { nations, playersByNation } = nationIndex(rosters)
writeJson(path.join(PUBLIC, "games", "nations.json"), nations)
const duelloUlke: DuelloUlkeData = { clubs: duello.clubs, nations: playersByNation }
for (const [id] of nations) if (!duelloUlke.nations[id]?.length) errors.push(`duello ulke: nation ${id} has no players`)
writeJson(path.join(PUBLIC, "games", "duello-ulke.json"), duelloUlke)
console.log(`[games] duello ulke: ${nations.length} nations`)
// Keep league-stat games separate. All club matching uses the existing Düello index URL.
const europe = withSuperligAppearances(loadEurope(), rosters)
const ranking = playerRanking(rosters, europe)
const index = playerIndex(allSeasons).sort(ranking.compareRows)
const clubIndex = playerIndex(rosters).sort(ranking.compareRows)
writeJson(path.join(PUBLIC, "games", "players.json"), index)
writeJson(path.join(PUBLIC, "games", "duello-players.json"), clubIndex)
console.log(`[games] players: ${index.length} league, ${clubIndex.length} including the Cup`)

// Düello Avrupa: 100 European clubs. Turkish clubs and players keep their Süper Lig names.
const superligClubs = new Map([...data.clubs].map(([id, club]) => [id, club.name]))
const superligPlayers = new Map([...rosters.players].map(([id, player]) => [id, player.name]))
const avrupaClubShards = avrupaDuelloShards(europe, superligPlayers)
for (const id of Object.keys(europe.clubs)) if (!avrupaClubShards[id]) errors.push(`duello avrupa: club ${id} has no players`)
const avrupaIndex = avrupaPlayers(europe, superligPlayers)
const rankedAvrupaIndex = [...avrupaIndex].sort(ranking.compareRows)
const avrupaOrder = new Map(rankedAvrupaIndex.map(([id], index) => [id, index]))
const avrupaSearchShards = avrupaPlayerShards(avrupaIndex)
const avrupaInfix = avrupaInfixShards(avrupaIndex)
const avrupaDuelloDir = path.join(PUBLIC, "games", DUELLO_AVRUPA_DIR)
const avrupaPlayersDir = path.join(PUBLIC, "games", "avrupa-players")
// Keep old clients and the independently deployed Worker working during rollout.
writeJson(path.join(PUBLIC, "games", "duello-avrupa.json"), avrupaDuello(europe))
writeJson(path.join(PUBLIC, "games", "avrupa-players.json"), rankedAvrupaIndex)
fs.rmSync(avrupaDuelloDir, { recursive: true, force: true })
fs.rmSync(avrupaPlayersDir, { recursive: true, force: true })
for (const [clubId, rows] of Object.entries(avrupaClubShards)) {
  writeJson(path.join(avrupaDuelloDir, `${clubId}.json`), rows)
}
for (const [letter, rows] of Object.entries({ ...avrupaSearchShards, ...avrupaInfix })) {
  // Older clients read the third field as a hint and merge their shards alphabetically.
  writeJson(path.join(avrupaPlayersDir, `${letter}.json`), rows)
  const ranked = rankPlayerShard(rows, avrupaOrder)
  if (Buffer.byteLength(JSON.stringify(ranked)) >= 250 * 1024) errors.push(`avrupa: oversized search shard ${letter}`)
  writeJson(path.join(avrupaPlayersDir, "ranked", `${letter}.json`), ranked)
}
writeJson(path.join(PUBLIC, "games", "avrupa-teams.json"), avrupaTeams(europe, superligClubs))
console.log(
  `[games] duello avrupa: ${Object.keys(avrupaClubShards).length} club shards, ${avrupaIndex.length} players in ${Object.keys(avrupaSearchShards).length} letter shards`
)

const squads = kopruSquads(rosters)
const teammates = kopruGraph(squads)
emit("kopru", load<KopruPuzzle>("kopru"), (entry, dateKey) => {
  const puzzle = kopruFresh(rosters, teammates, entry)
  const error = kopruCheck(teammates, puzzle)
  if (error) errors.push(`kopru ${dateKey}: ${error}`)
  return puzzle
})
writeJson(path.join(PUBLIC, "games", "squads.json"), squads)
console.log(`[games] squads: ${squads.squads.length}`)

const fazlalik = fazlalikContext(data, allSeasons, rosters)
emit("fazlalik", load<FazlalikPuzzle>("fazlalik"), (entry, dateKey) => {
  const puzzle = fazlalikFresh(fazlalik, entry)
  for (const error of fazlalikCheck(fazlalik, puzzle)) errors.push(`fazlalik ${dateKey}: ${error}`)
  return puzzle
})

const hedef = hedefContext(data, allSeasons)
emit("hedef", load<HedefPuzzle>("hedef"), (entry, dateKey) => {
  const puzzle = hedefFresh(hedef, entry)
  for (const problem of hedefCheck(hedef, puzzle)) errors.push(`hedef ${dateKey}: ${problem}`)
  return puzzle
})

// Upcoming clues must still have one answer in the data.
const bulmaca = bulmacaContext(data, allSeasons, rosters)
const bulmacaSchedule = load<BulmacaEntry>("bulmaca")
emit("bulmaca", bulmacaSchedule, (entry, dateKey) => {
  for (const error of bulmacaCheck(bulmaca, dateKey, entry, bulmacaSchedule.days, dateKey >= today)) errors.push(`bulmaca ${dateKey}: ${error}`)
  return bulmacaFresh(entry)
})

// Upcoming answers must still match the data.
const kim = kimContext(data, allSeasons, rosters)
const kimSchedule = load<KimPuzzle>("kim")
emit("kim", kimSchedule, (entry, dateKey) => {
  const puzzle = kimPuzzle(kim, entry.player)
  for (const error of kimCheck(kim, dateKey, puzzle, kimSchedule.days, true)) errors.push(`kim ${dateKey}: ${error}`)
  return puzzle
})
const kimFile = kimPlayers(kim)
// Existing tabs and cached client bundles still request the original URL.
writeJson(path.join(PUBLIC, "games", "kim-players.json"), kimFile)
const kimShards = kimPlayerShards(kimFile)
const kimPlayersDir = path.join(PUBLIC, "games", "kim-players")
fs.rmSync(kimPlayersDir, { recursive: true, force: true })
writeJson(path.join(kimPlayersDir, "meta.json"), kimShards.meta)
let kimPlayerCount = 0
for (const [bucket, entries] of Object.entries(kimShards.shards)) {
  kimPlayerCount += Object.keys(entries).length
  writeJson(path.join(kimPlayersDir, `${bucket}.json`), entries)
}
console.log(`[games] kim players: ${kimPlayerCount} in ${Object.keys(kimShards.shards).length} shards`)

const alfabe = alfabeContext(data, rosters)
emit("alfabe", load<AlfabePuzzle>("alfabe"), (entry, dateKey) => {
  for (const problem of alfabeCheck(alfabe, entry)) errors.push(`alfabe ${dateKey}: ${problem}`)
  return alfabeFresh(alfabe, entry)
})

fs.rmSync(path.join(PUBLIC, "home"), { recursive: true, force: true })
for (let offset = 0; offset < HOME_DAYS; offset += 1) {
  const dateKey = addDays(firstDate, offset)
  const date = new Date(`${dateKey}T09:00:00Z`)
  const live = getLiveIlk10QuestionsForDate(ILK10_QUESTIONS, date)
  const ilk10 = pickDailyIlk10Question(live, date, ILK10_DATE_OVERRIDES, ILK10_DATE_INSERTIONS).question.shortLabel
  writeJson(path.join(PUBLIC, "home", `${dateKey}.json`), { dateKey, ilk10 })
}
console.log(`[games] home: ${HOME_DAYS} days`)

if (errors.length > 0) {
  for (const error of errors) console.error(`[games] ${error}`)
  process.exit(1)
}
