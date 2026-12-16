import fs from "node:fs"
import path from "node:path"
import { performance } from "node:perf_hooks"
import { describe, expect, it } from "vitest"
import { ILK10_QUESTIONS } from "@/data/ilk10-questions"
import { normalizeIlk10Answer } from "@/lib/ilk10"
import {
  type IndexedAutocompleteSuggestion,
  buildEntityAutocompletePool,
  buildExactTermSuggestionMap,
  compareAutocompleteSuggestions,
  getExactMatchingSuggestions,
  getExactMatchingSuggestionsFromMap,
  getExactUniqueSuggestionEntityId,
  getExactUniqueSuggestionEntityIdFromMap,
  getSuggestionMatchRank,
  searchIlk10Suggestions,
} from "@/lib/ilk10-autocomplete"
import { loadDataset } from "@/pipeline/games/dataset"
import { ILK10_ENTITY_TYPES, buildAutocompleteByEntity } from "@/lib/ilk10-build"
import type { Ilk10EntityType, Ilk10Question } from "@/types/ilk10"

const REPO_ROOT = path.resolve(__dirname, "..")
const AUTOCOMPLETE_RUNTIME_PATH = path.join(REPO_ROOT, "registry", "output", "autocomplete-runtime.json")

function referenceSearchSuggestions(
  pool: IndexedAutocompleteSuggestion[],
  query: string,
  limit = 8
): IndexedAutocompleteSuggestion[] {
  const normalizedGuess = normalizeIlk10Answer(query)
  if (!normalizedGuess || limit <= 0 || pool.length === 0) {
    return []
  }

  return pool
    .map((suggestion) => {
      const rank = getSuggestionMatchRank(suggestion, normalizedGuess)
      if (rank === null) return null
      return { suggestion, rank }
    })
    .filter((entry): entry is { suggestion: IndexedAutocompleteSuggestion; rank: number } => Boolean(entry))
    .sort((left, right) => {
      if (left.rank !== right.rank) return left.rank - right.rank
      // Stable sort preserves the full career order, including beyond the first eight matches.
      return left.suggestion.entityType === "player" ? 0 : compareAutocompleteSuggestions(left.suggestion, right.suggestion)
    })
    .slice(0, limit)
    .map((entry) => entry.suggestion)
}

describe("ilk10 autocomplete pre-sorted 12-bucket search and exact-term Map", () => {
  const rawAutocomplete = JSON.parse(fs.readFileSync(AUTOCOMPLETE_RUNTIME_PATH, "utf8"))
  const poolsByEntity = buildAutocompleteByEntity(ILK10_QUESTIONS, rawAutocomplete)

  it("indexes all current Süper Lig players without duplicating registry entries", () => {
    const season = loadDataset(2026)
    const terms = new Set(poolsByEntity.player.flatMap((entry) => [entry.normalizedLabel, ...entry.normalizedAliases]))
    for (const id of season.byPlayer.keys()) {
      const name = season.players.get(id)!.name
      expect(terms.has(normalizeIlk10Answer(name)), name).toBe(true)
    }
    for (const name of ["İsmail Duyu", "Dušan Vlahović", "Gift Orban", "Mason Greenwood", "İrfan Can Kahveci"]) {
      expect(poolsByEntity.player.filter((entry) => entry.normalizedLabel === normalizeIlk10Answer(name)), name).toHaveLength(1)
    }
  })

  it("distinguishes different players called Ruan and resolves every featured scorer", () => {
    const pool = poolsByEntity.player
    expect(pool.filter((entry) => entry.label === "Ruan").map((entry) => entry.labelWithMeta).sort())
      .toEqual(["Ruan · Alanyaspor", "Ruan · Göztepe"])
    const featured = ILK10_QUESTIONS.find((item) => item.id === "verified-seasonal-topscorers-2026-27")!
    const ids = new Set(pool.map((entry) => entry.id))
    for (const row of [...featured.answers, ...featured.belowCutoff!.entries]) {
      expect(ids.has(row.entityId!), row.value).toBe(true)
    }
  })

  it("ranks player matches by career, including surnames, before the result limit", () => {
    const pool = poolsByEntity.player
    for (const query of ["ard", "arda", "ARDA"]) {
      expect(searchIlk10Suggestions(pool, query, 2).map((player) => player.normalizedLabel)).toEqual(["ARDATURAN", "ARDAGULER"])
    }
    const kim = searchIlk10Suggestions(pool, "Kim Min-jae")[0]
    expect(kim).toEqual(searchIlk10Suggestions(pool, "Min-jae Kim")[0])
    expect(kim.label).toBe("Min-jae Kim")
    expect(searchIlk10Suggestions(pool, "gok", 1)[0].normalizedLabel).toBe("GOKHANINLER")
    expect(searchIlk10Suggestions(pool, "gokhan suzen")[0].normalizedLabel).toBe("GOKHANSUZEN")
    expect(searchIlk10Suggestions(pool, "Çalhanoğlu")[0].label).toBe("Hakan Çalhanoğlu")
  })

  it("still pre-sorts non-player entities by (label.length, Turkish Intl.Collator)", () => {
    for (const entityType of ILK10_ENTITY_TYPES) {
      if (entityType === "player") continue
      const pool = poolsByEntity[entityType]
      expect(pool.length).toBeGreaterThan(0)
      for (let i = 1; i < pool.length; i += 1) {
        expect(
          compareAutocompleteSuggestions(pool[i - 1], pool[i]),
          `${entityType} out of order at index ${i}: "${pool[i - 1].label}" vs "${pool[i].label}"`
        ).toBeLessThanOrEqual(0)
      }
    }
  })

  it("matches full-sort ranking exactly across 1-, 2-, and 3-char Turkish queries and all entity types", () => {
    const oneCharQueries = [
      "a",
      "b",
      "c",
      "ç",
      "e",
      "g",
      "ğ",
      "h",
      "i",
      "ı",
      "İ",
      "m",
      "o",
      "ö",
      "s",
      "ş",
      "u",
      "ü",
      "z",
    ]
    const twoCharQueries = [
      "al",
      "ar",
      "bu",
      "ca",
      "em",
      "fa",
      "ga",
      "ha",
      "ic",
      "me",
      "mu",
      "ok",
      "se",
      "şe",
      "yu",
      "za",
    ]
    const threeCharQueries = [
      "ale",
      "bur",
      "cün",
      "fat",
      "gal",
      "hak",
      "ica",
      "mus",
      "oka",
      "şen",
      "şük",
      "ter",
      "yıl",
      "gök",
      "baş",
    ]
    const edgeQueries = ["", "   ", "zzzzzz-no-match", "hakan şükür", "alex de souza"]

    const queriesByEntity: Record<Ilk10EntityType, string[]> = {
      player: [...oneCharQueries, ...twoCharQueries, ...threeCharQueries, ...edgeQueries],
      coach: [...oneCharQueries.slice(0, 8), "fa", "te", "şe", "ok", "fat", "ter", "şen", "luc", ...edgeQueries],
      referee: [...oneCharQueries.slice(0, 8), "cü", "ça", "ha", "fı", "cün", "çak", "hal", "met", ...edgeQueries],
      team: [...oneCharQueries.slice(0, 8), "ga", "fe", "be", "tr", "gal", "fen", "beş", "tra", "baş", ...edgeQueries],
    }

    for (const entityType of ILK10_ENTITY_TYPES) {
      const pool = poolsByEntity[entityType]
      for (const query of queriesByEntity[entityType]) {
        const expected = referenceSearchSuggestions(pool, query, 8)
        const actual = searchIlk10Suggestions(pool, query, 8)
        expect(actual.map((s) => s.id), `${entityType} query="${query}"`).toEqual(
          expected.map((s) => s.id)
        )
      }
    }
  })

  it("merges synthetic answer suggestions in sorted order and preserves exact ranking equivalence", () => {
    const basePool = poolsByEntity.player
    const syntheticQuestion: Ilk10Question = {
      id: "synthetic-order-test",
      prompt: "Synthetic test",
      shortLabel: "Synthetic",
      entityType: "player",
      category: "all-time",
      sourceLabel: "Synthetic test",
      answers: [
        { value: "Zzz Çok Uzun Sentetik Oyuncu İsmi", aliases: ["Zzz Sentetik"], entityId: "synth:long" },
        { value: "Åa", aliases: ["Aa Kısa"], entityId: "synth:short" },
        { value: "Şakir Sentetik", aliases: ["Şakir S."], entityId: "synth:mid" },
      ],
    }

    // Hidden-answer protection: empty basePool must still return []
    expect(buildEntityAutocompletePool(syntheticQuestion, [])).toEqual([])

    const mergedPool = buildEntityAutocompletePool(syntheticQuestion, basePool)
    expect(mergedPool.length).toBe(basePool.length + 3)

    expect(mergedPool.slice(0, basePool.length)).toEqual(basePool)
    expect(mergedPool.slice(-3).map((item) => item.label)).toEqual(["Åa", "Şakir Sentetik", "Zzz Çok Uzun Sentetik Oyuncu İsmi"])

    const queries = ["a", "aa", "şa", "şak", "şakir", "z", "zzz", "h", "ha", "hak"]
    for (const query of queries) {
      const expected = referenceSearchSuggestions(mergedPool, query, 8)
      const actual = searchIlk10Suggestions(mergedPool, query, 8)
      expect(actual.map((s) => s.id), `synthetic query="${query}"`).toEqual(expected.map((s) => s.id))
    }

    // When all answers are already in basePool, buildEntityAutocompletePool returns basePool directly
    const existingAnswerQuestion: Ilk10Question = {
      ...syntheticQuestion,
      id: "no-synthetic-needed",
      answers: [{ value: basePool[0].label, entityId: basePool[0].id }],
    }
    expect(buildEntityAutocompletePool(existingAnswerQuestion, basePool)).toBe(basePool)
  })

  it("resolves exact-term Map lookups identically to linear pool scans", () => {
    const playerPool = poolsByEntity.player
    const termMap = buildExactTermSuggestionMap(playerPool)

    const sampleTerms = [
      "",
      "nonexistent-player-xyz",
      playerPool[0].normalizedLabel,
      playerPool[100].normalizedLabel,
      playerPool[5000].normalizedLabel,
      normalizeIlk10Answer("Hakan Şükür"),
      normalizeIlk10Answer("Alex"),
      normalizeIlk10Answer("Burak Yılmaz"),
      normalizeIlk10Answer("Fernando Muslera"),
    ]

    // Also include an alias term and an ambiguous term (shared by multiple players) if present
    const aliasEntry = playerPool.find((entry) => entry.normalizedAliases.length > 0)
    if (aliasEntry) {
      sampleTerms.push(aliasEntry.normalizedAliases[0])
    }
    for (const [term, matches] of Array.from(termMap.entries())) {
      if (matches.length > 1) {
        sampleTerms.push(term)
        break
      }
    }

    for (const normalizedTerm of sampleTerms) {
      const expectedMatches = getExactMatchingSuggestions(playerPool, normalizedTerm)
      const actualMatches = getExactMatchingSuggestionsFromMap(termMap, normalizedTerm)
      expect(actualMatches.map((s) => s.id), `matches for "${normalizedTerm}"`).toEqual(
        expectedMatches.map((s) => s.id)
      )

      const expectedEntityId = getExactUniqueSuggestionEntityId(playerPool, normalizedTerm)
      const actualEntityId = getExactUniqueSuggestionEntityIdFromMap(termMap, normalizedTerm)
      expect(actualEntityId, `unique entityId for "${normalizedTerm}"`).toBe(expectedEntityId)
    }
  })

  it("keeps per-keystroke autocomplete latency under 1 ms on the full player pool", () => {
    const playerPool = poolsByEntity.player
    expect(playerPool.length).toBeGreaterThan(9000)

    const queries = ["a", "m", "h", "s", "b", "al", "ha", "mu", "bu", "şe", "hak", "mus", "bur", "ica"]

    // Warm up JIT
    for (let i = 0; i < 10; i += 1) {
      for (const q of queries) {
        searchIlk10Suggestions(playerPool, q, 8)
      }
    }

    const iterations = 20
    const start = performance.now()
    for (let i = 0; i < iterations; i += 1) {
      for (const q of queries) {
        searchIlk10Suggestions(playerPool, q, 8)
      }
    }
    const elapsedMs = performance.now() - start
    const avgMsPerQuery = elapsedMs / (iterations * queries.length)

    expect(avgMsPerQuery).toBeLessThan(1.0)
  })
})
