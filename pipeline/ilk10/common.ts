// Shared helpers for generating İlk10 draft questions.

import fs from "node:fs"
import path from "node:path"
import { ILK11_TEAM_AUTOCOMPLETE } from "@/data/ilk11-team-autocomplete"
import { getIlk10Candidates, normalizeIlk10Answer } from "@/lib/ilk10"
import type { Ilk10Answer, Ilk10Question } from "@/types/ilk10"
import { tenSlots, throughTenth } from "./ranking.mjs"

export const QUESTIONS_FILE = path.resolve(__dirname, "../../data/ilk10/questions.json")
const REGISTRY_FILE = path.resolve(__dirname, "../../registry/output/autocomplete-runtime.json")

export type PersonType = "player" | "coach" | "referee"
type RegistryEntry = { id: string; label: string }

const raw = JSON.parse(fs.readFileSync(REGISTRY_FILE, "utf8")).byEntityType as Record<PersonType, RegistryEntry[]>
export const registry: Record<PersonType, Map<number, RegistryEntry>> = {
  player: new Map(),
  coach: new Map(),
  referee: new Map(),
}
for (const type of Object.keys(registry) as PersonType[]) {
  for (const entry of raw[type] ?? []) {
    const tm = entry.id.match(/^[a-z]+:tm-(?:historical-)?(\d+)-/)?.[1]
    if (tm && !registry[type].has(Number(tm))) registry[type].set(Number(tm), entry)
  }
}

export const existingQuestions = JSON.parse(fs.readFileSync(QUESTIONS_FILE, "utf8")) as Ilk10Question[]

export type Ranked = { id: number; name: string; value: number; score: string }

const rejected = { short: 0, min: 0, registry: 0, sameName: 0, team: 0 }
const missing = new Map<string, number>()

export const fmt = (value: number) => value.toLocaleString("tr-TR")

type RankOptions = { order?: "asc" | "desc"; min?: number }

function rankedTen<T extends TeamRanked>(
  entries: T[],
  { order, min }: RankOptions,
  toAnswers: (eligible: T[]) => Ilk10Answer[] | null
): Ilk10Answer[] | null {
  const asc = order === "asc"
  const sorted = [...entries].sort((a, b) => (asc ? a.value - b.value : b.value - a.value))
  if (sorted.length < 10) return reject("short")
  const cutoff = sorted[9].value
  if (min !== undefined && (asc ? cutoff > min : cutoff < min)) return reject("min")

  const eligible = throughTenth(sorted, (entry) => entry.value)
  if (new Set(eligible.map((entry) => normalizeIlk10Answer(entry.name))).size !== eligible.length) return reject("sameName")
  const answers = toAnswers(eligible)
  return answers && tenSlots(answers, eligible.map((entry) => entry.value))
}

export function topTen(entries: Ranked[], type: PersonType, options: RankOptions = {}): Ilk10Answer[] | null {
  return rankedTen(entries, options, (top) => personAnswers(top, type))
}

// Ordered list of exactly ten, such as the last ten coaches of a club.
export function listOfTen(entries: Ranked[], type: PersonType): Ilk10Answer[] | null {
  if (entries.length < 10) return null
  const top = entries.slice(0, 10)
  if (new Set(top.map((entry) => normalizeIlk10Answer(entry.name))).size !== top.length) return reject("sameName")
  return personAnswers(top, type)
}

function reject(reason: keyof typeof rejected): null {
  rejected[reason] += 1
  return null
}

function personAnswers(top: Ranked[], type: PersonType): Ilk10Answer[] | null {
  const unknown = top.filter((entry) => !registry[type].has(entry.id))
  for (const entry of unknown) missing.set(`${entry.id} ${entry.name}`, (missing.get(`${entry.id} ${entry.name}`) ?? 0) + 1)
  if (unknown.length > 0) return reject("registry")
  if (new Set(top.map((entry) => entry.id)).size !== top.length) return reject("sameName")
  const surnames = top.map((entry) => entry.name.split(" ").at(-1) ?? "")
  return top.map((entry, index) => {
    const surname = surnames[index]
    const unique = surnames.filter((name) => name === surname).length === 1
    return {
      value: entry.name,
      entityId: registry[type].get(entry.id)!.id,
      scoreLabel: entry.score,
      ...(unique && surname.length >= 3 && surname !== entry.name ? { aliases: [surname] } : {}),
    }
  })
}

// Team answers must use names the team autocomplete already has, so drafts leave the live pool unchanged.
const teamTerms = new Set<string>()
for (const seed of ILK11_TEAM_AUTOCOMPLETE) teamTerms.add(normalizeIlk10Answer(seed.label))
for (const question of existingQuestions) {
  if (question.entityType !== "team") continue
  for (const answer of getIlk10Candidates(question.answers)) {
    for (const term of [answer.value, ...(answer.aliases ?? [])]) teamTerms.add(normalizeIlk10Answer(term))
  }
}

export type TeamRanked = { name: string; value: number; score: string }

export function teamTopTen(entries: TeamRanked[], options: RankOptions = {}): Ilk10Answer[] | null {
  return rankedTen(entries, options, (top) => {
    const unknown = top.filter((entry) => !teamTerms.has(normalizeIlk10Answer(entry.name)))
    for (const entry of unknown) missing.set(`team ${entry.name}`, (missing.get(`team ${entry.name}`) ?? 0) + 1)
    if (unknown.length > 0) return reject("team")
    return top.map((entry) => ({ value: entry.name, scoreLabel: entry.score }))
  })
}

export type Draft = {
  style: string
  question: Ilk10Question
}

export function draft(
  style: string,
  id: string,
  label: string,
  entityType: Ilk10Question["entityType"],
  category: Ilk10Question["category"],
  source: { label: string; url: string },
  answers: Ilk10Answer[] | null
): Draft | null {
  // lib/ilk10.ts treats season-stats ids ending in -goals or -assists as live.
  if (/-(goals|assists)$/.test(id)) throw new Error(`draft id ${id} would be picked up as live`)
  if (!answers) return null
  return {
    style,
    question: {
      id,
      status: "draft",
      shortLabel: label,
      prompt: label,
      entityType,
      category,
      sourceLabel: source.label,
      sourceUrl: source.url,
      answers,
    },
  }
}

// An answer matches another by entity id or by normalized name (hand-made questions often have no id).
const answerKeys = (answer: Ilk10Answer) => [answer.entityId, normalizeIlk10Answer(answer.value)].filter(Boolean) as string[]
const shared = (a: Ilk10Answer[], b: Set<string>) => a.filter((answer) => answerKeys(answer).some((key) => b.has(key))).length

// Appends drafts whose ids are new and whose answers share fewer than 8 names with any other question.
export function appendDrafts(drafts: Array<Draft | null>, tag: string) {
  const questions = JSON.parse(fs.readFileSync(QUESTIONS_FILE, "utf8")) as Ilk10Question[]
  const ids = new Set(questions.map((question) => question.id))
  const sets = questions.map((question) => new Set(getIlk10Candidates(question.answers).flatMap(answerKeys)))
  const added: Ilk10Question[] = []
  const styles = new Map<string, number>()
  let similar = 0
  let skipped = 0
  for (const entry of drafts) {
    if (!entry) {
      skipped += 1
      continue
    }
    if (ids.has(entry.question.id)) continue
    if (sets.some((other) => shared(getIlk10Candidates(entry.question.answers), other) >= 8)) {
      similar += 1
      continue
    }
    ids.add(entry.question.id)
    sets.push(new Set(getIlk10Candidates(entry.question.answers).flatMap(answerKeys)))
    added.push(entry.question)
    styles.set(entry.style, (styles.get(entry.style) ?? 0) + 1)
  }
  fs.writeFileSync(QUESTIONS_FILE, `${JSON.stringify([...questions, ...added], null, 2)}\n`)
  console.log(`[${tag}] added=${added.length} unusable=${skipped} similar=${similar} ${JSON.stringify(rejected)}`)
  if (process.env.ILK10_DEBUG) {
    for (const [name, count] of [...missing].sort((a, b) => b[1] - a[1]).slice(0, 40)) console.log(`  missing ${count}x ${name}`)
  }
  for (const [style, count] of styles) console.log(`  ${style}: ${count}`)
}
