import fs from "node:fs"
import path from "node:path"
import { ILK10_MERGED_PLAYER_IDS } from "@/data/ilk10/player-corrections"
import playerUpdates from "@/data/ilk10/player-updates.json"
import { ILK11_TEAM_AUTOCOMPLETE, type TeamAutocompleteSeed } from "@/data/ilk11-team-autocomplete"
import { STATS_SEASON } from "@/lib/games/season"
import standalone from "@/data/player-search/standalone.json"
import { loadEurope, withSuperligAppearances } from "@/pipeline/games/avrupa"
import { loadDataset, withCup } from "@/pipeline/games/dataset"
import { playerRanking } from "@/pipeline/games/player-ranking"
import { getTurkeyDateKey } from "@/lib/date"
import {
  ILK10_DATE_INSERTIONS,
  ILK10_DATE_OVERRIDES,
  getIlk10Candidates,
  getLiveIlk10QuestionsForDate,
  normalizeIlk10Answer,
  pickDailyIlk10Question,
} from "@/lib/ilk10"
import {
  PLAYER_PARTS,
  compactPlayer,
  type AutocompleteSuggestion,
  type Ilk10DailyPayload,
  type Ilk10EntityTypeSchedule,
  type IndexedAutocompleteSuggestion,
  type TrimmedAutocompleteEntry,
  compareAutocompleteSuggestions,
  getExactAnswerTerms,
  getExactSuggestionTerms,
  getSuggestionResolvedEntityId,
  toIndexedSuggestion,
  trimAutocompleteSuggestion,
  uniqueTerms,
} from "@/lib/ilk10-autocomplete"
import type { Ilk10Answer, Ilk10EntityType, Ilk10Question } from "@/types/ilk10"

export const ILK10_ENTITY_TYPES: Ilk10EntityType[] = ["player", "coach", "referee", "team"]
export const ILK10_GOLDEN_START_DATE = "2026-02-01"
export const ILK10_GOLDEN_END_DATE = "2027-12-31"
export const ILK10_DEFAULT_FORWARD_DAYS = 400

type RawAutocompleteRuntimeFile = {
  byEntityType?: Partial<
    Record<
      Ilk10EntityType,
      Array<
        AutocompleteSuggestion & {
          searchKey?: string
          provisional?: boolean
        }
      >
    >
  >
}

export function buildTeamAutocompleteSuggestions(
  questions: Ilk10Question[],
  teamSeeds: TeamAutocompleteSeed[] = ILK11_TEAM_AUTOCOMPLETE
): IndexedAutocompleteSuggestion[] {
  const suggestions = new Map<string, AutocompleteSuggestion>()
  const addCandidate = (candidate: string, aliases: string[] = []) => {
    const normalizedCandidate = normalizeIlk10Answer(candidate)
    if (!normalizedCandidate) {
      return
    }

    const existing = suggestions.get(normalizedCandidate)
    if (existing) {
      existing.aliases = uniqueTerms([...existing.aliases, ...aliases])
      return
    }

    suggestions.set(normalizedCandidate, {
      id: `team:${normalizedCandidate}`,
      entityType: "team",
      label: candidate,
      labelWithMeta: candidate,
      aliases: uniqueTerms(aliases),
    })
  }

  for (const seed of teamSeeds) {
    addCandidate(seed.label, seed.aliases ?? [])
  }

  for (const question of questions) {
    if (question.entityType !== "team") {
      continue
    }

    for (const answer of getIlk10Candidates(question.answers)) {
      const candidates = uniqueTerms([answer.value, ...(answer.aliases ?? [])])
      for (const candidate of candidates) {
        const aliases = candidates.filter((value) => value !== candidate)
        addCandidate(candidate, aliases)
      }
    }
  }

  return Array.from(suggestions.values())
    .map((suggestion) => toIndexedSuggestion(suggestion))
    .sort(compareAutocompleteSuggestions)
}

export function buildExactTermToEntityIdMap(
  suggestions: IndexedAutocompleteSuggestion[]
): Map<string, Set<string>> {
  const termMap = new Map<string, Set<string>>()
  for (const suggestion of suggestions) {
    const entityId = getSuggestionResolvedEntityId(suggestion)
    if (!entityId) continue

    for (const term of getExactSuggestionTerms(suggestion)) {
      if (!term) continue
      const existing = termMap.get(term)
      if (existing) {
        existing.add(entityId)
      } else {
        termMap.set(term, new Set([entityId]))
      }
    }
  }

  return termMap
}

function transfermarktId(id: string): number | undefined {
  const match = id.match(/^player:tm-(?:historical-)?(\d+)(?:-|$)/)
  return match ? Number(match[1]) : undefined
}

function buildPlayerAutocompleteSuggestions(entries: AutocompleteSuggestion[]): IndexedAutocompleteSuggestion[] {
  if (!entries.length) return []
  const players = new Map(entries.map((player) => [player.id, player]))
  // Include registry corrections, recent arrivals and pre-1985 answers in the same ranked pool every day.
  for (const { id, label, aliases = [] } of playerUpdates) {
    const current = players.get(id)
    players.set(id, {
      id,
      entityType: "player",
      label,
      labelWithMeta: label,
      aliases: uniqueTerms([...(current?.aliases ?? []), ...aliases]),
    })
  }
  for (const [oldId, id] of ILK10_MERGED_PLAYER_IDS) {
    const old = players.get(oldId)
    const player = players.get(id)
    if (!old || !player) continue
    players.delete(oldId)
    players.set(id, { ...player, aliases: uniqueTerms([...player.aliases, old.label, ...old.aliases]) })
  }
  // The registry predates some current-season arrivals. Prefer its IDs so saved guesses
  // and explicit answer IDs keep resolving, including players with a different spelling.
  const byTm = new Map<number, AutocompleteSuggestion>()
  const labels = new Map<string, AutocompleteSuggestion>()
  for (const entry of players.values()) {
    const tm = transfermarktId(entry.id)
    if (tm) byTm.set(tm, entry)
    labels.set(normalizeIlk10Answer(entry.label), entry)
  }
  const league = loadDataset(0)
  const clubLabel = (label: string, player: number) => {
    const club = league.byPlayer.get(player)?.at(-1)?.club
    return club ? `${label} · ${league.clubs.get(club)!.name}` : label
  }
  for (const [player, stints] of league.byPlayer) {
    if (stints.at(-1)?.season !== STATS_SEASON) continue
    const label = league.players.get(player)!.name
    const existing = byTm.get(player)
    if (existing) {
      if (label !== existing.label) players.set(existing.id, { ...existing, aliases: uniqueTerms([...existing.aliases, label]) })
    } else {
      const other = labels.get(normalizeIlk10Answer(label))
      const otherTm = other && transfermarktId(other.id)
      // A matching FBref record can stand in for a missing ID. Distinct TM IDs are namesakes.
      if (other && !otherTm) continue
      if (other && otherTm) {
        players.set(other.id, { ...other, labelWithMeta: clubLabel(other.label, otherTm) })
      }
      const id = `player:tm-${player}`
      const entry = { id, entityType: "player" as const, label, labelWithMeta: other ? clubLabel(label, player) : label, aliases: [] }
      players.set(id, entry)
      labels.set(normalizeIlk10Answer(label), entry)
    }
  }
  const rosters = withCup(league)
  const ranking = playerRanking(rosters, withSuperligAppearances(loadEurope(), rosters))
  const standaloneIds: Record<string, number> = standalone
  return Array.from(players.values(), (entry) => ({
    entry,
    player: transfermarktId(entry.id) ?? standaloneIds[entry.id] ?? 0,
  }))
    .sort((a, b) => ranking.compare(a.player, b.player, a.entry.label, b.entry.label) || a.entry.id.localeCompare(b.entry.id))
    .map(({ entry }) => toIndexedSuggestion(entry))
}

export function buildAutocompleteByEntity(
  questions: Ilk10Question[],
  rawAutocompleteData: RawAutocompleteRuntimeFile,
  teamSeeds: TeamAutocompleteSeed[] = ILK11_TEAM_AUTOCOMPLETE
): Record<Ilk10EntityType, IndexedAutocompleteSuggestion[]> {
  const byEntityType = rawAutocompleteData.byEntityType ?? {}
  return {
    player: buildPlayerAutocompleteSuggestions(byEntityType.player ?? []),
    coach: (byEntityType.coach ?? [])
      .map((suggestion) => toIndexedSuggestion(suggestion))
      .sort(compareAutocompleteSuggestions),
    referee: (byEntityType.referee ?? [])
      .map((suggestion) => toIndexedSuggestion(suggestion))
      .sort(compareAutocompleteSuggestions),
    team: buildTeamAutocompleteSuggestions(questions, teamSeeds),
  }
}

export function enrichQuestionsWithEntityIds(
  questions: Ilk10Question[],
  autocompleteByEntity: Record<Ilk10EntityType, IndexedAutocompleteSuggestion[]>
): Ilk10Question[] {
  const entityLookupByTerm: Record<Ilk10EntityType, Map<string, Set<string>>> = {
    player: buildExactTermToEntityIdMap(autocompleteByEntity.player),
    coach: buildExactTermToEntityIdMap(autocompleteByEntity.coach),
    referee: buildExactTermToEntityIdMap(autocompleteByEntity.referee),
    team: buildExactTermToEntityIdMap(autocompleteByEntity.team),
  }

  return questions.map((question) => {
    const termLookup = entityLookupByTerm[question.entityType]
    const enrich = (answer: Ilk10Answer): Ilk10Answer => {
      if (answer.entityId) {
        const merged = ILK10_MERGED_PLAYER_IDS.get(answer.entityId)
        return merged ? { ...answer, entityId: merged } : answer
      }
      const matches = new Set<string>()
      for (const term of getExactAnswerTerms(answer)) {
        for (const id of Array.from(termLookup.get(term) ?? [])) matches.add(id)
      }
      return matches.size === 1 ? { ...answer, entityId: Array.from(matches)[0] } : answer
    }
    return {
      ...question,
      answers: question.answers.map((answer) => answer.cutoffAlternatives
        ? { ...enrich(answer), cutoffAlternatives: answer.cutoffAlternatives.map(enrich) }
        : enrich(answer)
      ),
    }
  })
}

export function dateKeyToDayIndex(dateKey: string): number {
  const [year, month, day] = dateKey.split("-").map(Number)
  return Math.floor(Date.UTC(year, month - 1, day) / 86_400_000)
}

export function dayIndexToDateKey(dayIndex: number): string {
  const date = new Date(dayIndex * 86_400_000)
  const year = date.getUTCFullYear()
  const month = String(date.getUTCMonth() + 1).padStart(2, "0")
  const day = String(date.getUTCDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

export function addDaysToDateKey(dateKey: string, deltaDays: number): string {
  return dayIndexToDateKey(dateKeyToDayIndex(dateKey) + deltaDays)
}

export function turkeyNoonForDateKey(dateKey: string): Date {
  return new Date(`${dateKey}T09:00:00Z`)
}

export type BuildIlk10StaticDataOptions = {
  repoRoot?: string
  outDir?: string
  startDateKey?: string
  endDateKey?: string
  forwardDays?: number
  todayDateKey?: string
}

export type BuildIlk10StaticDataResult = {
  dailyCount: number
  firstDateKey: string
  lastDateKey: string
  autocompleteCounts: Record<Ilk10EntityType, number>
  outDir: string
}

export function buildIlk10StaticData(
  options: BuildIlk10StaticDataOptions = {}
): BuildIlk10StaticDataResult {
  const repoRoot = options.repoRoot ?? process.cwd()
  const outDir = options.outDir ?? path.join(repoRoot, "public", "data", "ilk10")
  const todayDateKey = options.todayDateKey ?? getTurkeyDateKey(new Date())
  const forwardDays = options.forwardDays ?? ILK10_DEFAULT_FORWARD_DAYS

  const defaultStart = todayDateKey < ILK10_GOLDEN_START_DATE ? todayDateKey : ILK10_GOLDEN_START_DATE
  const forwardEnd = addDaysToDateKey(todayDateKey, forwardDays)
  const defaultEnd = forwardEnd > ILK10_GOLDEN_END_DATE ? forwardEnd : ILK10_GOLDEN_END_DATE

  const startDateKey = options.startDateKey ?? defaultStart
  const endDateKey = options.endDateKey ?? defaultEnd

  const questionsPath = path.join(repoRoot, "data", "ilk10", "questions.json")
  const autocompletePath = path.join(repoRoot, "registry", "output", "autocomplete-runtime.json")

  const rawQuestions = JSON.parse(fs.readFileSync(questionsPath, "utf8")) as Ilk10Question[]
  const rawAutocomplete = JSON.parse(fs.readFileSync(autocompletePath, "utf8")) as RawAutocompleteRuntimeFile

  const autocompleteByEntity = buildAutocompleteByEntity(rawQuestions, rawAutocomplete)
  const enrichedQuestions = enrichQuestionsWithEntityIds(rawQuestions, autocompleteByEntity)

  const dailyDir = path.join(outDir, "daily")
  const autocompleteDir = path.join(outDir, "autocomplete")
  fs.rmSync(dailyDir, { recursive: true, force: true })
  fs.rmSync(autocompleteDir, { recursive: true, force: true })
  fs.mkdirSync(dailyDir, { recursive: true })
  fs.mkdirSync(autocompleteDir, { recursive: true })

  const startDayIndex = dateKeyToDayIndex(startDateKey)
  const endDayIndex = dateKeyToDayIndex(endDateKey)
  if (endDayIndex < startDayIndex) {
    throw new Error(`Invalid ilk10 date range: ${startDateKey}..${endDateKey}`)
  }

  const defaultEntityType: Ilk10EntityType = "player"
  const entityTypeByDate: Record<string, Ilk10EntityType> = {}
  let dailyCount = 0
  for (let day = startDayIndex; day <= endDayIndex; day += 1) {
    const dateKey = dayIndexToDateKey(day)
    const date = turkeyNoonForDateKey(dateKey)
    const liveQuestions = getLiveIlk10QuestionsForDate(enrichedQuestions, date)
    const pick = pickDailyIlk10Question(
      liveQuestions,
      date,
      ILK10_DATE_OVERRIDES,
      ILK10_DATE_INSERTIONS
    )

    const payload: Ilk10DailyPayload = {
      dateKey: pick.dateKey,
      dayIndex: pick.dayIndex,
      question: pick.question,
    }

    if (pick.question.entityType !== defaultEntityType) {
      entityTypeByDate[dateKey] = pick.question.entityType
    }

    fs.writeFileSync(path.join(dailyDir, `${dateKey}.json`), JSON.stringify(payload), "utf8")
    dailyCount += 1
  }

  const entityTypeSchedule: Ilk10EntityTypeSchedule = {
    defaultEntityType,
    firstDateKey: startDateKey,
    lastDateKey: endDateKey,
    byDate: entityTypeByDate,
  }
  fs.writeFileSync(
    path.join(outDir, "entity-types.json"),
    JSON.stringify(entityTypeSchedule),
    "utf8"
  )

  const autocompleteCounts = {} as Record<Ilk10EntityType, number>
  for (const entityType of ILK10_ENTITY_TYPES) {
    const trimmedEntries: TrimmedAutocompleteEntry[] = autocompleteByEntity[entityType].map((suggestion) =>
      trimAutocompleteSuggestion(suggestion)
    )
    autocompleteCounts[entityType] = trimmedEntries.length
    if (entityType === "player") {
      const size = Math.ceil(trimmedEntries.length / PLAYER_PARTS)
      for (let part = 0; part < PLAYER_PARTS; part++) {
        const rows = trimmedEntries.slice(part * size, (part + 1) * size).map(compactPlayer)
        fs.writeFileSync(path.join(autocompleteDir, `player-${part}.json`), JSON.stringify(rows), "utf8")
      }
    }
    // Preserve the original URL for cached clients and offline data validators.
    fs.writeFileSync(
      path.join(autocompleteDir, `${entityType}.json`),
      JSON.stringify(trimmedEntries),
      "utf8"
    )
  }

  return {
    dailyCount,
    firstDateKey: startDateKey,
    lastDateKey: endDateKey,
    autocompleteCounts,
    outDir,
  }
}
