// Adds Transfermarkt-derived İlk10 questions to data/ilk10/questions.json as drafts.
// Existing questions are left untouched; questions with a tie at 10th place are skipped.
// Usage: npx tsx pipeline/ilk10/drafts.ts

import fs from "node:fs"
import path from "node:path"
import type { Ilk10Answer, Ilk10Question } from "@/types/ilk10"
import { type Stint, currentSeason, loadDataset, seasonLabel } from "../games/dataset"
import { getTurkeyDateKey } from "@/lib/date"

const QUESTIONS = path.resolve(__dirname, "../../data/ilk10/questions.json")
const REGISTRY = path.resolve(__dirname, "../../registry/output/autocomplete-runtime.json")
const SOURCE = "Transfermarkt Süper Lig 2000/01+"

const data = loadDataset()
const lastComplete = currentSeason(getTurkeyDateKey(new Date())) - 1
const complete = data.stints.filter((stint) => stint.season <= lastComplete)
const range = `2000/01–${seasonLabel(lastComplete)}`

const registry = new Map<number, { id: string; label: string }>()
for (const entry of JSON.parse(fs.readFileSync(REGISTRY, "utf8")).byEntityType.player as Array<{ id: string; label: string }>) {
  const tm = entry.id.match(/^player:tm-(?:historical-)?(\d+)-/)?.[1]
  if (tm) registry.set(Number(tm), entry)
}

type Metric = "goals" | "apps" | "minutes"
const UNIT: Record<Metric, string> = { goals: "gol", apps: "maç", minutes: "dk" }

function topTen(stints: Stint[], metric: Metric): Ilk10Answer[] | null {
  const sums = new Map<number, number>()
  for (const stint of stints) sums.set(stint.player, (sums.get(stint.player) ?? 0) + stint[metric])
  const ranked = Array.from(sums).sort((a, b) => b[1] - a[1])
  if (ranked.length < 11 || ranked[9][1] === ranked[10][1] || ranked[9][1] === 0) return null
  const top = ranked.slice(0, 10)
  if (top.some(([player]) => !registry.has(player))) return null
  const names = top.map(([player]) => data.players.get(player)?.name ?? registry.get(player)!.label)
  const surnames = names.map((name) => name.split(" ").at(-1) ?? "")
  return top.map(([player, value], index) => {
    const surname = surnames[index]
    const unique = surnames.filter((name) => name === surname).length === 1
    return {
      value: names[index],
      entityId: registry.get(player)!.id,
      scoreLabel: `${value.toLocaleString("tr-TR")} ${UNIT[metric]}`,
      ...(unique && surname.length >= 3 && surname !== names[index] ? { aliases: [surname] } : {}),
    }
  })
}

function question(id: string, label: string, category: Ilk10Question["category"], answers: Ilk10Answer[] | null): Ilk10Question | null {
  if (!answers) return null
  return {
    id,
    status: "draft",
    shortLabel: label,
    prompt: label,
    entityType: "player",
    category,
    sourceLabel: SOURCE,
    sourceUrl: "https://www.transfermarkt.com/super-lig/startseite/wettbewerb/TR1",
    answers,
  }
}

const drafts: Array<Ilk10Question | null> = []
const seasonsByClub = new Map<number, Set<number>>()
for (const stint of complete) seasonsByClub.set(stint.club, (seasonsByClub.get(stint.club) ?? new Set()).add(stint.season))

for (const [club, seasons] of seasonsByClub) {
  if (seasons.size < 10) continue
  const name = data.clubs.get(club)?.name ?? String(club)
  const stints = complete.filter((stint) => stint.club === club)
  drafts.push(question(`tm-club-${club}-top-scorers`, `${name}: Süper Lig'de en çok gol (${range})`, "all-time", topTen(stints, "goals")))
  drafts.push(question(`tm-club-${club}-most-apps`, `${name}: Süper Lig'de en çok maç (${range})`, "all-time", topTen(stints, "apps")))
}

const foreign = complete.filter((stint) => !(data.players.get(stint.player)?.nat ?? []).includes("Türkiye"))
drafts.push(question("tm-superlig-foreign-top-scorers", `Süper Lig'de en çok gol atan yabancılar (${range})`, "all-time", topTen(foreign, "goals")))
drafts.push(question("tm-superlig-foreign-most-apps", `Süper Lig'de en çok maça çıkan yabancılar (${range})`, "all-time", topTen(foreign, "apps")))
drafts.push(question("tm-superlig-most-apps", `Süper Lig'de en çok maça çıkanlar (${range})`, "all-time", topTen(complete, "apps")))

for (let season = 2000; season <= lastComplete; season += 1) {
  const stints = complete.filter((stint) => stint.season === season)
  drafts.push(question(`tm-season-${season}-most-minutes`, `${seasonLabel(season)} Süper Lig'de en çok süre alanlar`, "season-stats", topTen(stints, "minutes")))
}

const questions = JSON.parse(fs.readFileSync(QUESTIONS, "utf8")) as Ilk10Question[]
const existing = new Set(questions.map((entry) => entry.id))
const added = drafts.filter((entry): entry is Ilk10Question => entry !== null && !existing.has(entry.id))
fs.writeFileSync(QUESTIONS, `${JSON.stringify([...questions, ...added], null, 2)}\n`)
console.log(`[ilk10-drafts] added=${added.length} skipped=${drafts.length - added.length}`)
