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

export const PLAYER_PARTS = 4
export type PlayerEntry = [id: string, label: string, meta?: string | null, aliases?: string[]]

export function compactPlayer({ id, label, labelWithMeta, aliases }: TrimmedAutocompleteEntry): PlayerEntry {
  if (aliases?.length) return [id, label, labelWithMeta ?? null, aliases]
  return labelWithMeta ? [id, label, labelWithMeta] : [id, label]
}

export function expandPlayer([id, label, meta, aliases]: PlayerEntry): TrimmedAutocompleteEntry {
  return { id, label, labelWithMeta: meta ?? undefined, aliases }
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

const ILK10_LABEL_COLLATOR = new Intl.Collator("tr")
const MATCH_RANK_BUCKET_COUNT = 12

export function compareAutocompleteSuggestions(
  left: Pick<AutocompleteSuggestion, "label">,
  right: Pick<AutocompleteSuggestion, "label">
): number {
  if (left.label.length !== right.label.length) {
    return left.label.length - right.label.length
  }
  return ILK10_LABEL_COLLATOR.compare(left.label, right.label)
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
  // The token separators are also removed by normalizeIlk10Answer.
  const labelTokens = getSearchTokens(suggestion.label)
  const normalizedLabel = labelTokens.join("")
  const aliasTokens: string[] = []
  const normalizedAliases = suggestion.aliases.map((alias) => {
    const tokens = getSearchTokens(alias)
    aliasTokens.push(...tokens)
    return tokens.join("")
  })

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

export function buildExactTermSuggestionMap(
  suggestions: IndexedAutocompleteSuggestion[]
): Map<string, IndexedAutocompleteSuggestion[]> {
  const termMap = new Map<string, IndexedAutocompleteSuggestion[]>()
  const addTerm = (term: string, suggestion: IndexedAutocompleteSuggestion) => {
    if (!term) return
    const existing = termMap.get(term)
    if (existing) {
      if (existing[existing.length - 1] !== suggestion) {
        existing.push(suggestion)
      }
    } else {
      termMap.set(term, [suggestion])
    }
  }

  for (let i = 0; i < suggestions.length; i += 1) {
    const suggestion = suggestions[i]
    addTerm(suggestion.normalizedLabel, suggestion)
    const aliases = suggestion.normalizedAliases
    for (let j = 0; j < aliases.length; j += 1) {
      addTerm(aliases[j], suggestion)
    }
  }

  return termMap
}

export function getExactMatchingSuggestionsFromMap(
  termMap: Map<string, IndexedAutocompleteSuggestion[]>,
  normalizedGuess: string
): IndexedAutocompleteSuggestion[] {
  if (!normalizedGuess) return []
  return termMap.get(normalizedGuess) ?? []
}

export function getExactUniqueSuggestionEntityIdFromMap(
  termMap: Map<string, IndexedAutocompleteSuggestion[]>,
  normalizedGuess: string
): string | undefined {
  const matches = getExactMatchingSuggestionsFromMap(termMap, normalizedGuess)
  if (matches.length === 0) return undefined

  let uniqueEntityId: string | undefined
  for (let i = 0; i < matches.length; i += 1) {
    const entityId = getSuggestionResolvedEntityId(matches[i])
    if (!entityId) continue
    if (uniqueEntityId === undefined) {
      uniqueEntityId = entityId
    } else if (uniqueEntityId !== entityId) {
      return undefined
    }
  }

  return uniqueEntityId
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
  normalizedGuess: string,
  maxRank = MATCH_RANK_BUCKET_COUNT - 1
): number | null {
  if (maxRank < 0) return null

  const { normalizedLabel, normalizedAliases, labelTokens, aliasTokens } = suggestion

  if (maxRank === 0) {
    return normalizedLabel === normalizedGuess ? 0 : null
  }

  const labelMatchIndex = normalizedLabel.indexOf(normalizedGuess)
  const hasLabelMatch = labelMatchIndex !== -1

  if (hasLabelMatch && labelMatchIndex === 0 && normalizedLabel.length === normalizedGuess.length) {
    return 0
  }

  const hasAliases = normalizedAliases.length > 0
  let aliasHasMatch = false
  let aliasStartsWith = false
  if (hasAliases) {
    for (let i = 0; i < normalizedAliases.length; i += 1) {
      const alias = normalizedAliases[i]
      const idx = alias.indexOf(normalizedGuess)
      if (idx !== -1) {
        aliasHasMatch = true
        if (idx === 0) {
          if (alias.length === normalizedGuess.length) return 1
          aliasStartsWith = true
        }
      }
    }
  }

  if (!hasLabelMatch && !aliasHasMatch) return null
  if (maxRank < 2) return null

  if (hasLabelMatch) {
    for (let i = 0; i < labelTokens.length; i += 1) {
      if (labelTokens[i] === normalizedGuess) return 2
    }
  }
  if (maxRank < 3) return null

  if (aliasHasMatch) {
    for (let i = 0; i < aliasTokens.length; i += 1) {
      if (aliasTokens[i] === normalizedGuess) return 3
    }
  }
  if (maxRank < 4) return null

  if (labelMatchIndex === 0) return 4
  if (maxRank < 5) return null

  if (aliasStartsWith) return 5
  if (maxRank < 6) return null

  if (hasLabelMatch) {
    for (let i = 0; i < labelTokens.length; i += 1) {
      if (labelTokens[i].startsWith(normalizedGuess)) return 6
    }
  }
  if (maxRank < 7) return null

  if (aliasHasMatch) {
    for (let i = 0; i < aliasTokens.length; i += 1) {
      if (aliasTokens[i].startsWith(normalizedGuess)) return 7
    }
  }
  if (maxRank < 8) return null

  if (hasLabelMatch) return 8
  if (maxRank < 9) return null

  if (aliasHasMatch) return 9
  if (maxRank < 10) return null

  if (hasLabelMatch) {
    for (let i = 0; i < labelTokens.length; i += 1) {
      if (labelTokens[i].includes(normalizedGuess)) return 10
    }
  }
  if (maxRank < 11) return null

  if (aliasHasMatch) {
    for (let i = 0; i < aliasTokens.length; i += 1) {
      if (aliasTokens[i].includes(normalizedGuess)) return 11
    }
  }

  return null
}

type ExactRankIndex = {
  rank0: Map<string, IndexedAutocompleteSuggestion[]>
  rank1: Map<string, IndexedAutocompleteSuggestion[]>
  rank2: Map<string, IndexedAutocompleteSuggestion[]>
  rank3: Map<string, IndexedAutocompleteSuggestion[]>
}

const exactRankIndexCache = new WeakMap<IndexedAutocompleteSuggestion[], ExactRankIndex>()

function pushUniqueToTermMap(
  map: Map<string, IndexedAutocompleteSuggestion[]>,
  term: string,
  suggestion: IndexedAutocompleteSuggestion
): void {
  if (!term) return
  const existing = map.get(term)
  if (existing) {
    if (existing[existing.length - 1] !== suggestion) {
      existing.push(suggestion)
    }
  } else {
    map.set(term, [suggestion])
  }
}

function getOrCreateExactRankIndex(pool: IndexedAutocompleteSuggestion[]): ExactRankIndex {
  const cached = exactRankIndexCache.get(pool)
  if (cached) return cached

  const rank0 = new Map<string, IndexedAutocompleteSuggestion[]>()
  const rank1 = new Map<string, IndexedAutocompleteSuggestion[]>()
  const rank2 = new Map<string, IndexedAutocompleteSuggestion[]>()
  const rank3 = new Map<string, IndexedAutocompleteSuggestion[]>()

  for (let i = 0; i < pool.length; i += 1) {
    const suggestion = pool[i]
    pushUniqueToTermMap(rank0, suggestion.normalizedLabel, suggestion)

    const aliases = suggestion.normalizedAliases
    for (let j = 0; j < aliases.length; j += 1) {
      pushUniqueToTermMap(rank1, aliases[j], suggestion)
    }

    const labelTokens = suggestion.labelTokens
    for (let j = 0; j < labelTokens.length; j += 1) {
      pushUniqueToTermMap(rank2, labelTokens[j], suggestion)
    }

    const aliasTokens = suggestion.aliasTokens
    for (let j = 0; j < aliasTokens.length; j += 1) {
      pushUniqueToTermMap(rank3, aliasTokens[j], suggestion)
    }
  }

  const index: ExactRankIndex = { rank0, rank1, rank2, rank3 }
  exactRankIndexCache.set(pool, index)
  return index
}

function getSubstringMatchRank(
  suggestion: IndexedAutocompleteSuggestion,
  normalizedGuess: string,
  maxRank: number
): number | null {
  const { normalizedLabel, normalizedAliases, labelTokens, aliasTokens } = suggestion

  const labelMatchIndex = normalizedLabel.indexOf(normalizedGuess)
  const hasLabelMatch = labelMatchIndex !== -1
  if (labelMatchIndex === 0) return 4
  if (maxRank < 5) return null

  const hasAliases = normalizedAliases.length > 0
  let aliasHasMatch = false
  if (hasAliases) {
    for (let i = 0; i < normalizedAliases.length; i += 1) {
      const idx = normalizedAliases[i].indexOf(normalizedGuess)
      if (idx !== -1) {
        if (idx === 0) return 5
        aliasHasMatch = true
      }
    }
  }

  if (!hasLabelMatch && !aliasHasMatch) return null
  if (maxRank < 6) return null

  if (hasLabelMatch) {
    for (let i = 0; i < labelTokens.length; i += 1) {
      if (labelTokens[i].startsWith(normalizedGuess)) return 6
    }
  }
  if (maxRank < 7) return null

  if (aliasHasMatch) {
    for (let i = 0; i < aliasTokens.length; i += 1) {
      if (aliasTokens[i].startsWith(normalizedGuess)) return 7
    }
  }
  if (maxRank < 8) return null

  if (hasLabelMatch) return 8
  if (maxRank < 9) return null

  if (aliasHasMatch) return 9
  if (maxRank < 10) return null

  if (hasLabelMatch) {
    for (let i = 0; i < labelTokens.length; i += 1) {
      if (labelTokens[i].includes(normalizedGuess)) return 10
    }
  }
  if (maxRank < 11) return null

  if (aliasHasMatch) {
    for (let i = 0; i < aliasTokens.length; i += 1) {
      if (aliasTokens[i].includes(normalizedGuess)) return 11
    }
  }

  return null
}

export function searchIlk10Suggestions(
  pool: IndexedAutocompleteSuggestion[],
  query: string,
  limit = 8
): IndexedAutocompleteSuggestion[] {
  const normalizedGuess = normalizeIlk10Answer(query)
  if (!normalizedGuess || limit <= 0 || pool.length === 0) {
    return []
  }

  const exactIndex = getOrCreateExactRankIndex(pool)
  const results: IndexedAutocompleteSuggestion[] = []
  let seenExact: Set<IndexedAutocompleteSuggestion> | null = null

  const exactMaps = [exactIndex.rank0, exactIndex.rank1, exactIndex.rank2, exactIndex.rank3]
  for (let r = 0; r < 4; r += 1) {
    const matches = exactMaps[r].get(normalizedGuess)
    if (!matches) continue
    for (let j = 0; j < matches.length; j += 1) {
      const suggestion = matches[j]
      if (seenExact?.has(suggestion)) continue
      if (!seenExact) seenExact = new Set()
      seenExact.add(suggestion)
      results.push(suggestion)
      if (results.length >= limit) {
        return results
      }
    }
  }

  const remaining = limit - results.length
  const buckets: IndexedAutocompleteSuggestion[][] = [[], [], [], [], [], [], [], []]
  let maxRank = MATCH_RANK_BUCKET_COUNT - 1

  for (let i = 0; i < pool.length; i += 1) {
    const suggestion = pool[i]
    if (seenExact?.has(suggestion)) continue

    const rank = getSubstringMatchRank(suggestion, normalizedGuess, maxRank)
    if (rank === null) continue

    buckets[rank - 4].push(suggestion)

    let total = 0
    for (let r = 4; r <= maxRank; r += 1) {
      total += buckets[r - 4].length
      if (total >= remaining) {
        maxRank = r - 1
        break
      }
    }

    if (maxRank < 4) {
      break
    }
  }

  for (let b = 0; b < buckets.length && results.length < limit; b += 1) {
    const bucket = buckets[b]
    for (let j = 0; j < bucket.length && results.length < limit; j += 1) {
      results.push(bucket[j])
    }
  }

  return results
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

  if (syntheticSuggestions.length === 0) {
    return basePool
  }

  syntheticSuggestions.sort(compareAutocompleteSuggestions)

  const merged: IndexedAutocompleteSuggestion[] = new Array(
    basePool.length + syntheticSuggestions.length
  )
  let baseIdx = 0
  let synthIdx = 0
  let outIdx = 0

  while (baseIdx < basePool.length && synthIdx < syntheticSuggestions.length) {
    if (compareAutocompleteSuggestions(syntheticSuggestions[synthIdx], basePool[baseIdx]) <= 0) {
      merged[outIdx++] = syntheticSuggestions[synthIdx++]
    } else {
      merged[outIdx++] = basePool[baseIdx++]
    }
  }
  while (synthIdx < syntheticSuggestions.length) {
    merged[outIdx++] = syntheticSuggestions[synthIdx++]
  }
  while (baseIdx < basePool.length) {
    merged[outIdx++] = basePool[baseIdx++]
  }

  return merged
}
