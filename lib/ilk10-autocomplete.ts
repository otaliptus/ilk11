import { normalizeIlk10Answer } from "@/lib/ilk10"
import type { Ilk10Answer, Ilk10EntityType, Ilk10Question } from "@/types/ilk10"

export type Ilk10DailyPayload = {
  dateKey: string
  dayIndex: number
  question: Ilk10Question
}

export type Ilk10EntityTypeSchedule = {
  defaultEntityType: Ilk10EntityType
  firstDateKey: string
  lastDateKey: string
  byDate: Record<string, Ilk10EntityType>
}

export function getScheduledEntityType(
  schedule: Ilk10EntityTypeSchedule,
  dateKey: string
): Ilk10EntityType | null {
  if (Object.prototype.hasOwnProperty.call(schedule.byDate, dateKey)) {
    return schedule.byDate[dateKey]
  }
  if (dateKey >= schedule.firstDateKey && dateKey <= schedule.lastDateKey) {
    return schedule.defaultEntityType
  }
  return null
}

export type TrimmedAutocompleteEntry = {
  id: string
  label: string
  labelWithMeta?: string
  aliases?: string[]
}

export type AutocompleteSuggestion = {
  id: string
  entityType: Ilk10EntityType
  label: string
  labelWithMeta: string
  aliases: string[]
  resolvedEntityId?: string
}

export type IndexedAutocompleteSuggestion = AutocompleteSuggestion & {
  normalizedLabel: string
  normalizedAliases: string[]
  labelTokens: string[]
  aliasTokens: string[]
}

export function uniqueTerms(values: string[]): string[] {
  return Array.from(new Set(values.filter(Boolean)))
}

export function getSearchTokens(input: string): string[] {
  return String(input ?? "")
    .split(/[\s\-'.’`]+/)
    .map((token) => normalizeIlk10Answer(token))
    .filter(Boolean)
}

export function trimAutocompleteSuggestion(
  suggestion: Pick<AutocompleteSuggestion, "id" | "label" | "labelWithMeta" | "aliases">
): TrimmedAutocompleteEntry {
  const entry: TrimmedAutocompleteEntry = {
    id: suggestion.id,
    label: suggestion.label,
  }

  if (suggestion.labelWithMeta && suggestion.labelWithMeta !== suggestion.label) {
    entry.labelWithMeta = suggestion.labelWithMeta
  }

  const normalizedLabel = normalizeIlk10Answer(suggestion.label)
  const labelTokens = new Set(getSearchTokens(suggestion.label))
  const seenNormalizedAliases = new Set<string>()
  const trimmedAliases: string[] = []

  for (const alias of uniqueTerms(suggestion.aliases)) {
    const normalizedAlias = normalizeIlk10Answer(alias)
    if (!normalizedAlias) continue
    if (normalizedAlias === normalizedLabel) continue
    if (labelTokens.has(normalizedAlias)) continue
    if (seenNormalizedAliases.has(normalizedAlias)) continue
    seenNormalizedAliases.add(normalizedAlias)
    trimmedAliases.push(alias)
  }

  if (trimmedAliases.length > 0) {
    entry.aliases = trimmedAliases
  }

  return entry
}

export function toIndexedSuggestion(suggestion: AutocompleteSuggestion): IndexedAutocompleteSuggestion {
  const normalizedLabel = normalizeIlk10Answer(suggestion.label)
  const normalizedAliases = suggestion.aliases.map((alias) => normalizeIlk10Answer(alias))
  const labelTokens = getSearchTokens(suggestion.label)
  const aliasTokens = suggestion.aliases.flatMap((alias) => getSearchTokens(alias))

  return {
    ...suggestion,
    resolvedEntityId: suggestion.resolvedEntityId ?? suggestion.id,
    normalizedLabel,
    normalizedAliases,
    labelTokens,
    aliasTokens,
  }
}

export function decodeTrimmedAutocomplete(
  entries: TrimmedAutocompleteEntry[],
  entityType: Ilk10EntityType
): IndexedAutocompleteSuggestion[] {
  return entries.map((entry) =>
    toIndexedSuggestion({
      id: entry.id,
      entityType,
      label: entry.label,
      labelWithMeta: entry.labelWithMeta ?? entry.label,
      aliases: entry.aliases ?? [],
    })
  )
}

export function createSyntheticSuggestion(
  id: string,
  entityType: Ilk10EntityType,
  label: string,
  aliases: string[] = [],
  resolvedEntityId?: string
): IndexedAutocompleteSuggestion {
  return toIndexedSuggestion({
    id,
    entityType,
    label,
    labelWithMeta: label,
    aliases,
    resolvedEntityId,
  })
}

export function getExactAnswerTerms(answer: Ilk10Answer): string[] {
  return uniqueTerms(
    [answer.value, ...(answer.aliases ?? [])].map((candidate) => normalizeIlk10Answer(candidate))
  )
}

export function getSuggestionResolvedEntityId(suggestion: IndexedAutocompleteSuggestion): string | undefined {
  return suggestion.resolvedEntityId ?? suggestion.id
}

export function getExactSuggestionTerms(suggestion: IndexedAutocompleteSuggestion): string[] {
  return uniqueTerms([suggestion.normalizedLabel, ...suggestion.normalizedAliases])
}

export function getExactMatchingSuggestions(
  suggestions: IndexedAutocompleteSuggestion[],
  normalizedGuess: string
): IndexedAutocompleteSuggestion[] {
  return suggestions.filter((suggestion) => getExactSuggestionTerms(suggestion).includes(normalizedGuess))
}

export function getExactUniqueSuggestionEntityId(
  suggestions: IndexedAutocompleteSuggestion[],
  normalizedGuess: string
): string | undefined {
  const uniqueEntityIds = Array.from(
    new Set(
      getExactMatchingSuggestions(suggestions, normalizedGuess)
        .map((suggestion) => getSuggestionResolvedEntityId(suggestion))
        .filter((entityId): entityId is string => Boolean(entityId))
    )
  )

  return uniqueEntityIds.length === 1 ? uniqueEntityIds[0] : undefined
}

export function getSuggestionMatchRank(
  suggestion: IndexedAutocompleteSuggestion,
  normalizedGuess: string
): number | null {
  const { normalizedLabel, normalizedAliases, labelTokens, aliasTokens } = suggestion

  if (normalizedLabel === normalizedGuess) return 0
  if (normalizedAliases.includes(normalizedGuess)) return 1
  if (labelTokens.includes(normalizedGuess)) return 2
  if (aliasTokens.includes(normalizedGuess)) return 3
  if (normalizedLabel.startsWith(normalizedGuess)) return 4
  if (normalizedAliases.some((alias) => alias.startsWith(normalizedGuess))) return 5
  if (labelTokens.some((token) => token.startsWith(normalizedGuess))) return 6
  if (aliasTokens.some((token) => token.startsWith(normalizedGuess))) return 7
  if (normalizedLabel.includes(normalizedGuess)) return 8
  if (normalizedAliases.some((alias) => alias.includes(normalizedGuess))) return 9
  if (labelTokens.some((token) => token.includes(normalizedGuess))) return 10
  if (aliasTokens.some((token) => token.includes(normalizedGuess))) return 11

  return null
}

export function getMatchingAnswerIndexesBySuggestion(
  questionAnswers: Ilk10Answer[],
  suggestion: IndexedAutocompleteSuggestion
): number[] {
  const suggestionEntityId = getSuggestionResolvedEntityId(suggestion)
  if (suggestionEntityId) {
    const entityMatches = questionAnswers.flatMap((answer, index) =>
      answer.entityId === suggestionEntityId ? [index] : []
    )
    if (entityMatches.length > 0) {
      return entityMatches
    }
  }

  return questionAnswers.flatMap((answer, index) =>
    getExactAnswerTerms(answer).some((candidate) => getExactSuggestionTerms(suggestion).includes(candidate))
      ? [index]
      : []
  )
}

export function resolveGuessToAnswerValue(questionAnswers: Ilk10Answer[], rawGuess: string): string {
  const normalizedGuess = normalizeIlk10Answer(rawGuess)
  if (!normalizedGuess) {
    return rawGuess
  }

  const directMatchingAnswerIndexes = questionAnswers.flatMap((answer, index) =>
    [answer.value, ...(answer.aliases ?? [])]
      .map((candidate) => normalizeIlk10Answer(candidate))
      .includes(normalizedGuess)
      ? [index]
      : []
  )
  return directMatchingAnswerIndexes.length === 1
    ? questionAnswers[directMatchingAnswerIndexes[0]].value
    : rawGuess
}

export function buildEntityAutocompletePool(
  question: Ilk10Question,
  basePool: IndexedAutocompleteSuggestion[]
): IndexedAutocompleteSuggestion[] {
  // Synthetic suggestions must never expose the answers as the only choices.
  if (basePool.length === 0) return []

  const entityType = question.entityType
  const normalizedBaseLabels = new Set<string>()
  for (const suggestion of basePool) {
    if (suggestion.normalizedLabel) {
      normalizedBaseLabels.add(suggestion.normalizedLabel)
    }
    for (const normalizedAlias of suggestion.normalizedAliases) {
      if (normalizedAlias) {
        normalizedBaseLabels.add(normalizedAlias)
      }
    }
  }

  const syntheticSuggestions = question.answers
    .map((answer, index) => {
      const normalizedValue = normalizeIlk10Answer(answer.value)
      if (!normalizedValue || normalizedBaseLabels.has(normalizedValue)) {
        return null
      }

      return createSyntheticSuggestion(
        `answer:${question.id}:${index}`,
        entityType,
        answer.value,
        answer.aliases ?? [],
        answer.entityId
      )
    })
    .filter((suggestion): suggestion is IndexedAutocompleteSuggestion => Boolean(suggestion))

  return [...syntheticSuggestions, ...basePool]
}
