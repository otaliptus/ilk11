import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { ILK10_QUESTIONS } from "@/data/ilk10-questions"
import { getTurkeyDateKey } from "@/lib/date"
import * as ilk10 from "@/lib/ilk10"
import {
  type Ilk10DailyPayload,
  type IndexedAutocompleteSuggestion,
  type TrimmedAutocompleteEntry,
  buildEntityAutocompletePool,
  decodeTrimmedAutocomplete,
  getSuggestionMatchRank,
} from "@/lib/ilk10-autocomplete"
import {
  ILK10_DEFAULT_FORWARD_DAYS,
  ILK10_ENTITY_TYPES,
  addDaysToDateKey,
  buildAutocompleteByEntity,
  buildIlk10StaticData,
  enrichQuestionsWithEntityIds,
  turkeyNoonForDateKey,
} from "@/lib/ilk10-build"
import type { Ilk10EntityType } from "@/types/ilk10"

const REPO_ROOT = path.resolve(__dirname, "..")
const GOLDEN_ILK10_PATH = path.join(__dirname, "golden", "ilk10.json")
const AUTOCOMPLETE_RUNTIME_PATH = path.join(REPO_ROOT, "registry", "output", "autocomplete-runtime.json")
const PUBLIC_ILK10_DIR = path.join(REPO_ROOT, "public", "data", "ilk10")

function rankTopSuggestions(
  pool: IndexedAutocompleteSuggestion[],
  query: string,
  limit = 8
): Array<{ id: string; rank: number; labelWithMeta: string }> {
  const normalizedGuess = ilk10.normalizeIlk10Answer(query)
  if (!normalizedGuess) return []

  return pool
    .map((suggestion) => {
      const rank = getSuggestionMatchRank(suggestion, normalizedGuess)
      if (rank === null) return null
      return { suggestion, rank }
    })
    .filter((entry): entry is { suggestion: IndexedAutocompleteSuggestion; rank: number } => Boolean(entry))
    .sort((left, right) => {
      if (left.rank !== right.rank) return left.rank - right.rank
      if (left.suggestion.label.length !== right.suggestion.label.length) {
        return left.suggestion.label.length - right.suggestion.label.length
      }
      return left.suggestion.label.localeCompare(right.suggestion.label)
    })
    .slice(0, limit)
    .map(({ suggestion, rank }) => ({
      id: suggestion.id,
      rank,
      labelWithMeta: suggestion.labelWithMeta,
    }))
}

describe("ilk10 prebuilt daily JSON and trimmed autocomplete", () => {
  let artifactDir = PUBLIC_ILK10_DIR
  let tempDir: string | null = null

  const rawAutocomplete = JSON.parse(fs.readFileSync(AUTOCOMPLETE_RUNTIME_PATH, "utf8"))
  const originalAutocompleteByEntity = buildAutocompleteByEntity(ILK10_QUESTIONS, rawAutocomplete)
  const originalEnrichedQuestions = enrichQuestionsWithEntityIds(ILK10_QUESTIONS, originalAutocompleteByEntity)

  beforeAll(() => {
    const hasPublicDaily = fs.existsSync(path.join(PUBLIC_ILK10_DIR, "daily"))
    const hasPublicAutocomplete = fs.existsSync(path.join(PUBLIC_ILK10_DIR, "autocomplete"))
    if (!hasPublicDaily || !hasPublicAutocomplete) {
      tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "ilk10-prebuilt-test-"))
      artifactDir = tempDir
      buildIlk10StaticData({ repoRoot: REPO_ROOT, outDir: artifactDir })
    }
  })

  afterAll(() => {
    if (tempDir) {
      fs.rmSync(tempDir, { recursive: true, force: true })
    }
  })

  it("matches golden question IDs and exact enriched cache tokens for every date in tests/golden/ilk10.json", () => {
    const golden = JSON.parse(fs.readFileSync(GOLDEN_ILK10_PATH, "utf8")) as Record<string, string>
    const dailyDir = path.join(artifactDir, "daily")

    for (const [dateKey, expectedQuestionId] of Object.entries(golden)) {
      const filePath = path.join(dailyDir, `${dateKey}.json`)
      expect(fs.existsSync(filePath), `missing daily JSON for ${dateKey}`).toBe(true)

      const payload = JSON.parse(fs.readFileSync(filePath, "utf8")) as Ilk10DailyPayload
      const date = turkeyNoonForDateKey(dateKey)
      const expectedLive = ilk10.getLiveIlk10QuestionsForDate(originalEnrichedQuestions, date)
      const expectedPick = ilk10.pickDailyIlk10Question(
        expectedLive,
        date,
        ilk10.ILK10_DATE_OVERRIDES,
        ilk10.ILK10_DATE_INSERTIONS
      )

      expect(payload.dateKey).toBe(dateKey)
      expect(payload.dayIndex).toBe(expectedPick.dayIndex)
      expect(payload.question.id).toBe(expectedQuestionId)
      expect(ilk10.getIlk10QuestionCacheToken(payload.question)).toBe(
        ilk10.getIlk10QuestionCacheToken(expectedPick.question)
      )

      if (dateKey >= "2026-04-28") {
        expect(payload.question.status ?? "live").toBe("live")
      }
    }

    const futureDateKey = addDaysToDateKey(getTurkeyDateKey(new Date()), ILK10_DEFAULT_FORWARD_DAYS)
    expect(fs.existsSync(path.join(dailyDir, `${futureDateKey}.json`))).toBe(true)
  })

  it("trims unread fields and decodes with full parity and identical search rankings for all four entity types", () => {
    const queriesByEntity: Record<Ilk10EntityType, string[]> = {
      player: ["hakan", "şükür", "alex", "burak yılmaz", "muslera", "icardi", "gökhan"],
      coach: ["fatih", "terim", "şenol", "okan buruk", "daum", "lucescu"],
      referee: ["cüneyt", "çakır", "halil umut", "fırat", "mete"],
      team: ["galatasaray", "fenerbahçe", "beşiktaş", "trabzon", "başakşehir", "bursa"],
    }

    for (const entityType of ILK10_ENTITY_TYPES) {
      const filePath = path.join(artifactDir, "autocomplete", `${entityType}.json`)
      expect(fs.existsSync(filePath), `missing autocomplete JSON for ${entityType}`).toBe(true)

      const rawEntries = JSON.parse(fs.readFileSync(filePath, "utf8")) as Array<Record<string, unknown>>
      const originalPool = originalAutocompleteByEntity[entityType]
      expect(rawEntries.length).toBe(originalPool.length)

      for (const entry of rawEntries) {
        expect(entry).not.toHaveProperty("searchKey")
        expect(entry).not.toHaveProperty("provisional")
        expect(entry).not.toHaveProperty("entityType")
        if ("labelWithMeta" in entry) {
          expect(entry.labelWithMeta).not.toBe(entry.label)
        }
        if ("aliases" in entry) {
          const aliases = entry.aliases as string[]
          expect(aliases.length).toBeGreaterThan(0)
          expect(aliases).not.toContain(entry.label)
        }
      }

      const decodedPool = decodeTrimmedAutocomplete(
        rawEntries as unknown as TrimmedAutocompleteEntry[],
        entityType
      )
      expect(decodedPool.length).toBe(originalPool.length)

      for (let i = 0; i < originalPool.length; i += 1) {
        expect(decodedPool[i].id).toBe(originalPool[i].id)
        expect(decodedPool[i].label).toBe(originalPool[i].label)
        expect(decodedPool[i].labelWithMeta).toBe(originalPool[i].labelWithMeta)
        const expectedAliases = Array.from(
          new Set(originalPool[i].aliases.filter((alias) => alias && alias !== originalPool[i].label))
        )
        expect(decodedPool[i].aliases).toEqual(expectedAliases)
      }

      for (const query of queriesByEntity[entityType]) {
        expect(rankTopSuggestions(decodedPool, query)).toEqual(rankTopSuggestions(originalPool, query))
      }
    }
  })

  it("performs zero normalizeIlk10Answer calls at module import and zero redundant re-normalization on basePool", async () => {
    const normalizeSpy = vi.spyOn(ilk10, "normalizeIlk10Answer")
    normalizeSpy.mockClear()

    vi.resetModules()
    await import("@/components/ilk10-game-page")
    expect(normalizeSpy).toHaveBeenCalledTimes(0)

    const playerEntries = JSON.parse(
      fs.readFileSync(path.join(artifactDir, "autocomplete", "player.json"), "utf8")
    ) as TrimmedAutocompleteEntry[]
    const decodedPlayers = decodeTrimmedAutocomplete(playerEntries, "player")
    const playerQuestion = originalEnrichedQuestions.find(
      (question) => question.entityType === "player" && (question.status ?? "live") === "live"
    )!

    normalizeSpy.mockClear()
    const pool = buildEntityAutocompletePool(playerQuestion, decodedPlayers)
    expect(pool.length).toBeGreaterThanOrEqual(decodedPlayers.length)
    // Only the 10 question answers (plus any synthetic fallback tokens) are normalized — never the 9,440-entry basePool.
    expect(normalizeSpy.mock.calls.length).toBeLessThan(100)

    normalizeSpy.mockRestore()
  })
})
