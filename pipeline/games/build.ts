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
  HocaPuzzle,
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
import { clubName, loadDataset, nationIndex, playerIndex } from "./dataset"
import { countryLabel } from "./labels"
import { fazlalikCheck, fazlalikContext } from "./fazlalik"
import { KESISIM_MIN_ANSWERS, type KesisimEntry, clubMembers, hangisiFresh, kariyerFresh, kesisimAnswers } from "./generate"
import { hedefCheck, hedefContext, hedefFresh } from "./hedef"
import { coachIndex, readCoaches, teamIndex } from "./hoca"
import { kacPool, readKacSources } from "./kac"
import { kimCheck, kimContext, kimPlayers, kimPlayerShards } from "./kim"
import { kopruCheck, kopruFresh, kopruGraph, kopruSquads } from "./kopru"
import { addDays, dayNumber, readSchedule, type Schedule } from "./schedule-file"

const MIN_DAYS_AHEAD = 30
const HOME_DAYS = 400
const PUBLIC = path.resolve(__dirname, "../../public/data")

const today = getTurkeyDateKey(new Date())
const firstDate = addDays(today, -2)
const data = loadDataset()
const allSeasons = loadDataset(0)
const members = clubMembers(allSeasons)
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

emit("hoca", load<HocaPuzzle>("hoca"), (entry, dateKey) => {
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
  return entry
})

// Upcoming answers must still match the data.
const kacQuestions = new Map(kacPool(readKacSources(today)).map((question) => [question.id, question]))
const kacUsed = new Set<string>()
emit("kac", load<KacPuzzle>("kac"), (entry, dateKey) => {
  if (entry.questions.length !== 5) errors.push(`kac ${dateKey}: ${entry.questions.length} questions`)
  for (const question of entry.questions) {
    if (kacUsed.has(question.id)) errors.push(`kac ${dateKey}: ${question.id} repeats`)
    kacUsed.add(question.id)
    const fresh = kacQuestions.get(question.id)
    if (dateKey >= today && (fresh?.answer !== question.answer || fresh.text !== question.text)) {
      errors.push(`kac ${dateKey}: ${question.id} is now ${fresh ? `${fresh.answer} · ${fresh.text}` : "gone"}`)
    }
  }
  return entry
})

writeJson(path.join(PUBLIC, "games", "coaches.json"), coaches)
writeJson(path.join(PUBLIC, "games", "teams.json"), teams)
console.log(`[games] coaches: ${coaches.length}, teams: ${teams.length}`)

const duello: DuelloData = { clubs: {} }
for (const [club, players] of members) duello.clubs[club] = [...players]
for (const id of teamIds) if (!duello.clubs[id]) errors.push(`duello: team ${id} has no players`)
writeJson(path.join(PUBLIC, "games", "duello.json"), duello)

const { nations, byName: nationIds } = nationIndex(allSeasons)
writeJson(path.join(PUBLIC, "games", "nations.json"), nations)
const duelloUlke: DuelloUlkeData = { clubs: duello.clubs, nations: {} }
for (const playerId of allSeasons.byPlayer.keys()) {
  const raw = allSeasons.players.get(playerId)?.nat[0]?.trim()
  if (!raw) continue
  const nationId = nationIds.get(countryLabel(raw))
  if (!nationId) continue
  const list = duelloUlke.nations[nationId] ?? []
  list.push(playerId)
  duelloUlke.nations[nationId] = list
}
for (const list of Object.values(duelloUlke.nations)) list.sort((a, b) => a - b)
for (const [id] of nations) if (!duelloUlke.nations[id]?.length) errors.push(`duello ulke: nation ${id} has no players`)
writeJson(path.join(PUBLIC, "games", "duello-ulke.json"), duelloUlke)
console.log(`[games] duello ulke: ${nations.length} nations`)
// Both pickers use the same players and namesake hints.
const index = playerIndex(allSeasons)
writeJson(path.join(PUBLIC, "games", "players.json"), index)
writeJson(path.join(PUBLIC, "games", "duello-players.json"), index)
console.log(`[games] players: ${index.length}`)

// Düello Avrupa: 100 European clubs. Turkish clubs and players keep their Süper Lig names.
const europe = withSuperligAppearances(loadEurope(), allSeasons)
const superligClubs = new Map([...data.clubs].map(([id, club]) => [id, club.name]))
const superligPlayers = new Map([...data.players].map(([id, player]) => [id, player.name]))
const avrupaClubShards = avrupaDuelloShards(europe, superligPlayers)
for (const id of Object.keys(europe.clubs)) if (!avrupaClubShards[id]) errors.push(`duello avrupa: club ${id} has no players`)
const avrupaIndex = avrupaPlayers(europe, superligPlayers)
const avrupaSearchShards = avrupaPlayerShards(avrupaIndex)
const avrupaInfix = avrupaInfixShards(avrupaIndex)
const avrupaDuelloDir = path.join(PUBLIC, "games", DUELLO_AVRUPA_DIR)
const avrupaPlayersDir = path.join(PUBLIC, "games", "avrupa-players")
// Keep old clients and the independently deployed Worker working during rollout.
writeJson(path.join(PUBLIC, "games", "duello-avrupa.json"), avrupaDuello(europe))
writeJson(path.join(PUBLIC, "games", "avrupa-players.json"), avrupaIndex)
fs.rmSync(avrupaDuelloDir, { recursive: true, force: true })
fs.rmSync(avrupaPlayersDir, { recursive: true, force: true })
for (const [clubId, rows] of Object.entries(avrupaClubShards)) {
  writeJson(path.join(avrupaDuelloDir, `${clubId}.json`), rows)
}
for (const [letter, rows] of Object.entries({ ...avrupaSearchShards, ...avrupaInfix })) {
  writeJson(path.join(avrupaPlayersDir, `${letter}.json`), rows)
}
writeJson(path.join(PUBLIC, "games", "avrupa-teams.json"), avrupaTeams(europe, superligClubs))
console.log(
  `[games] duello avrupa: ${Object.keys(avrupaClubShards).length} club shards, ${avrupaIndex.length} players in ${Object.keys(avrupaSearchShards).length} letter shards`
)

const squads = kopruSquads(allSeasons)
const teammates = kopruGraph(squads)
emit("kopru", load<KopruPuzzle>("kopru"), (entry, dateKey) => {
  const puzzle = kopruFresh(allSeasons, teammates, entry)
  const error = kopruCheck(teammates, puzzle)
  if (error) errors.push(`kopru ${dateKey}: ${error}`)
  return puzzle
})
writeJson(path.join(PUBLIC, "games", "squads.json"), squads)
console.log(`[games] squads: ${squads.squads.length}`)

const fazlalik = fazlalikContext(data, allSeasons)
emit("fazlalik", load<FazlalikPuzzle>("fazlalik"), (entry, dateKey) => {
  for (const error of fazlalikCheck(fazlalik, entry)) errors.push(`fazlalik ${dateKey}: ${error}`)
  return entry
})

const hedef = hedefContext(data, allSeasons)
emit("hedef", load<HedefPuzzle>("hedef"), (entry, dateKey) => {
  for (const problem of hedefCheck(hedef, entry)) errors.push(`hedef ${dateKey}: ${problem}`)
  return hedefFresh(hedef, entry)
})

// Upcoming clues must still have one answer in the data.
const bulmaca = bulmacaContext(data, allSeasons)
const bulmacaSchedule = load<BulmacaEntry>("bulmaca")
emit("bulmaca", bulmacaSchedule, (entry, dateKey) => {
  for (const error of bulmacaCheck(bulmaca, dateKey, entry, bulmacaSchedule.days, dateKey >= today)) errors.push(`bulmaca ${dateKey}: ${error}`)
  return bulmacaFresh(entry)
})

// Upcoming answers must still match the data.
const kim = kimContext(data, allSeasons)
const kimSchedule = load<KimPuzzle>("kim")
emit("kim", kimSchedule, (entry, dateKey) => {
  for (const error of kimCheck(kim, dateKey, entry, kimSchedule.days, dateKey >= today)) errors.push(`kim ${dateKey}: ${error}`)
  return entry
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

const alfabe = alfabeContext(data, allSeasons)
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
