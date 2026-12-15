// Extends data/schedule/<game>.json up to --until. Existing dates are never changed.
// Usage: npx tsx pipeline/games/schedule.ts --until 2027-12-31 [--start 2026-12-08] [--game hoca]

import fs from "node:fs"
import path from "node:path"
import { getTurkeyDateKey } from "@/lib/date"
import type { AlfabePuzzle, FazlalikPuzzle, HangisiPuzzle, HedefPuzzle, HocaEntry, KacPuzzle, KariyerPuzzle, KimPuzzle, KopruPuzzle, NewGameKey } from "@/lib/games/types"
import { alfabeContext, generateAlfabe } from "./alfabe"
import { type BulmacaEntry, bulmacaContext, generateBulmaca } from "./bulmaca"
import { currentSeason, loadDataset, withCup } from "./dataset"
import { fazlalikContext, generateFazlalik } from "./fazlalik"
import {
  type KesisimEntry,
  generateHangisi,
  generateKariyer,
  generateKesisim,
  hangisiPools,
  kariyerCandidates,
} from "./generate"
import { generateHedef, hedefContext } from "./hedef"
import { generateHoca, hocaCandidates, readCoaches, readLineups } from "./hoca"
import { generateKac, kacPool, readKacSources } from "./kac"
import { generateKim, kimContext } from "./kim"
import { generateKopru, kopruContext } from "./kopru"
import { addDays, readSchedule, scheduleFile, type Schedule } from "./schedule-file"

function option(name: string): string | undefined {
  const index = process.argv.indexOf(name)
  return index >= 0 ? process.argv[index + 1] : undefined
}

const today = getTurkeyDateKey(new Date())
const until = option("--until")
const start = option("--start") ?? today
const only = option("--game")
if (!until || !/^\d{4}-\d{2}-\d{2}$/.test(until)) {
  console.error("usage: schedule.ts --until YYYY-MM-DD [--start YYYY-MM-DD] [--game <game>]")
  process.exit(1)
}

const data = loadDataset()
const allSeasons = loadDataset(0)
const current = currentSeason(today)

function extend<T>(game: NewGameKey, make: (dateKey: string, schedule: Schedule<T>) => T) {
  if (only && only !== game) return
  const schedule = readSchedule<T>(game) ?? { start, days: {} }
  let added = 0
  for (let dateKey = schedule.start; dateKey <= until!; dateKey = addDays(dateKey, 1)) {
    if (schedule.days[dateKey]) continue
    schedule.days[dateKey] = make(dateKey, schedule)
    added += 1
  }
  const days = Object.fromEntries(Object.entries(schedule.days).sort(([a], [b]) => a.localeCompare(b)))
  fs.mkdirSync(path.dirname(scheduleFile(game)), { recursive: true })
  fs.writeFileSync(scheduleFile(game), `${JSON.stringify({ start: schedule.start, days }, null, 1)}\n`)
  console.log(`[schedule] ${game}: +${added} (${schedule.start} .. ${Object.keys(days).at(-1)})`)
}

extend<KesisimEntry>("kesisim", (dateKey, schedule) => {
  const recent = Object.entries(schedule.days)
    .filter(([key]) => key < dateKey && key >= addDays(dateKey, -90))
    .map(([, entry]) => entry)
  return generateKesisim(data, dateKey, recent)
})

const candidates = kariyerCandidates(data, current, allSeasons)
console.log(`[schedule] kariyer candidates: ${candidates.length}`)
extend<KariyerPuzzle>("kariyer", (dateKey, schedule) => {
  const used = new Set(Object.values(schedule.days).map((entry) => entry.player))
  return generateKariyer(allSeasons, dateKey, candidates, used)
})

const pools = hangisiPools(allSeasons, current)
extend<HangisiPuzzle>("hangisi", (dateKey) => ({ rounds: generateHangisi(data, dateKey, pools) }))

const hoca = hocaCandidates(data, readCoaches(), readLineups(), today)
console.log(`[schedule] hoca candidates: ${hoca.stats.valid} of ${hoca.stats.rows} lineups (${hoca.stats.mapped} fully mapped)`)
extend<HocaEntry>("hoca", (dateKey, schedule) => {
  const used = new Set(Object.values(schedule.days).map((entry) => entry.match))
  return generateHoca(dateKey, hoca.candidates, used)
})

const rosters = withCup(allSeasons)
const kopru = kopruContext(data, rosters)
console.log(`[schedule] kopru pool: ${kopru.pool.length}`)
extend<KopruPuzzle>("kopru", (dateKey, schedule) => generateKopru(kopru, dateKey, schedule.days))

const fazlalik = fazlalikContext(data, allSeasons, rosters)
console.log(`[schedule] fazlalik trios: ${fazlalik.trios.length}, players: ${fazlalik.known.size}`)
extend<FazlalikPuzzle>("fazlalik", (dateKey, schedule) => generateFazlalik(fazlalik, dateKey, schedule.days))

const kac = kacPool(readKacSources(today))
console.log(`[schedule] kac pool: ${kac.length}`)
extend<KacPuzzle>("kac", (dateKey, schedule) => {
  const used = new Set(Object.values(schedule.days).flatMap((entry) => entry.questions.map((question) => question.id)))
  return { questions: generateKac(dateKey, kac, used) }
})

const hedef = hedefContext(data, allSeasons)
console.log(`[schedule] hedef pairs: ${hedef.tables.length}`)
extend<HedefPuzzle>("hedef", (dateKey, schedule) => generateHedef(hedef, dateKey, schedule.start, schedule.days))

const bulmaca = bulmacaContext(data, allSeasons, rosters)
console.log(`[schedule] bulmaca answers: ${bulmaca.pool.size}`)
extend<BulmacaEntry>("bulmaca", (dateKey, schedule) => generateBulmaca(bulmaca, dateKey, schedule.days))

const kim = kimContext(data, allSeasons, rosters)
console.log(`[schedule] kim pool: ${kim.pool.length}`)
extend<KimPuzzle>("kim", (dateKey, schedule) => generateKim(kim, dateKey, schedule.days))

const alfabe = alfabeContext(data, rosters)
console.log(`[schedule] alfabe clubs: ${alfabe.tables.length}`)
extend<AlfabePuzzle>("alfabe", (dateKey, schedule) => generateAlfabe(alfabe, dateKey, schedule.start, schedule.days))
