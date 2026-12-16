import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { ILK10_MERGED_PLAYER_IDS } from "@/data/ilk10/player-corrections"
import { ILK10_QUESTIONS } from "@/data/ilk10-questions"
import * as ilk10 from "@/lib/ilk10"
import {
  type Ilk10DailyPayload,
  type Ilk10EntityTypeSchedule,
  type IndexedAutocompleteSuggestion,
  type TrimmedAutocompleteEntry,
  type PlayerEntry,
  PLAYER_PARTS,
  expandPlayer,
  buildEntityAutocompletePool,
  decodeTrimmedAutocomplete,
  getExactMatchingSuggestions,
  getScheduledEntityType,
  getSearchTokens,
  getSuggestionMatchRank,
  resolveIlk10Suggestion,
  searchIlk10Suggestions,
  trimAutocompleteSuggestion,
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

function rankTopSuggestions(
  pool: IndexedAutocompleteSuggestion[],
  query: string,
  limit = 8
): Array<{ id: string; labelWithMeta: string }> {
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
      if (left.suggestion.entityType === "player") return 0
      if (left.suggestion.label.length !== right.suggestion.label.length) {
        return left.suggestion.label.length - right.suggestion.label.length
      }
      return left.suggestion.label.localeCompare(right.suggestion.label)
    })
    .slice(0, limit)
    .map(({ suggestion }) => ({
      id: suggestion.id,
      labelWithMeta: suggestion.labelWithMeta,
    }))
}

describe("ilk10 prebuilt daily JSON and trimmed autocomplete", () => {
  const todayDateKey = "2027-01-01"
  let artifactDir: string

  const rawAutocomplete = JSON.parse(fs.readFileSync(AUTOCOMPLETE_RUNTIME_PATH, "utf8"))
  const originalAutocompleteByEntity = buildAutocompleteByEntity(ILK10_QUESTIONS, rawAutocomplete)
  const originalEnrichedQuestions = enrichQuestionsWithEntityIds(ILK10_QUESTIONS, originalAutocompleteByEntity)

  beforeAll(() => {
    artifactDir = fs.mkdtempSync(path.join(os.tmpdir(), "ilk10-prebuilt-test-"))
    buildIlk10StaticData({ repoRoot: REPO_ROOT, outDir: artifactDir, todayDateKey })
  })

  afterAll(() => {
    if (artifactDir) fs.rmSync(artifactDir, { recursive: true, force: true })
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

    const futureDateKey = addDaysToDateKey(todayDateKey, ILK10_DEFAULT_FORWARD_DAYS)
    expect(fs.existsSync(path.join(dailyDir, `${futureDateKey}.json`))).toBe(true)
  })

  it("never offers the answers as the entire suggestion list when autocomplete is unavailable", () => {
    const question = originalEnrichedQuestions[0]
    expect(question.answers).toHaveLength(10)
    expect(buildEntityAutocompletePool(question, [])).toEqual([])
  })

  it("can pick every live and tied answer from the exported autocomplete", () => {
    for (const entityType of ILK10_ENTITY_TYPES) {
      const file = path.join(artifactDir, "autocomplete", `${entityType}.json`)
      const decoded = decodeTrimmedAutocomplete(JSON.parse(fs.readFileSync(file, "utf8")), entityType)
      for (const q of originalEnrichedQuestions) {
        if (q.entityType !== entityType) continue
        if ((q.status ?? "live") !== "live" && !q.answers.some((a) => a.cutoffAlternatives)) continue
        const pool = buildEntityAutocompletePool(q, decoded)
        if (entityType === "player" && (q.status ?? "live") === "live") {
          expect(pool.length, q.id).toBe(decoded.length)
        }
        const candidates = ilk10.getIlk10Candidates(q.answers)
        for (const [index, candidate] of candidates.entries()) {
          const label = `${q.id} · ${candidate.value}`
          const [top] = searchIlk10Suggestions(pool, candidate.value, 8)
          expect(top, label).toBeDefined()
          const { guess, entityId } = resolveIlk10Suggestion(candidates, top)
          const result = ilk10.applyIlk10Guess(q, ilk10.createInitialIlk10State(), guess, undefined, entityId)
          expect(result.guessEvent?.candidateIndex, label).toBe(index)
        }
      }
    }
  }, 20_000)

  it("keeps all verified names searchable once and maps both IDs to the same answer", () => {
    const file = path.join(artifactDir, "autocomplete", "player.json")
    const pool = decodeTrimmedAutocomplete(JSON.parse(fs.readFileSync(file, "utf8")), "player")
    const ids = new Set(pool.map(({ id }) => id))
    const labels = new Map<string, string>(rawAutocomplete.byEntityType.player.map(({ id, label }: { id: string; label: string }) => [id, label]))
    for (const [oldId, currentId] of ILK10_MERGED_PLAYER_IDS) {
      expect(ids.has(oldId), oldId).toBe(false)
      expect(ids.has(currentId), currentId).toBe(true)
      const oldName = labels.get(oldId)!
      expect(searchIlk10Suggestions(pool, oldName).map(({ id }) => id), oldName).toContain(currentId)
      expect(ilk10.matchIlk10Candidate([{ value: labels.get(currentId)!, entityId: currentId }], oldName, oldId), oldId).toBe(0)
    }
  })

  it("resolves both names and replays saved FBref IDs against the same person", () => {
    const oldId = "player:fbref-56f5e78f-dimitris-goutas"
    const currentId = "player:tm-191829-dimitrios-goutas"
    const id = "fbref-2025-2026-minutes"
    const raw = ILK10_QUESTIONS.find((item) => item.id === id)!
    const current = originalEnrichedQuestions.find((item) => item.id === id)!
    const pool = originalAutocompleteByEntity.player
    for (const name of ["Dimitris Goutas", "Dimitrios Goutas"]) {
      expect(searchIlk10Suggestions(pool, name)[0].id).toBe(currentId)
    }
    const saved = ilk10.applyIlk10Guess(raw, ilk10.createInitialIlk10State(), "Dimitris Goutas", undefined, oldId)
    expect(saved.status).toBe("correct")
    saved.nextState.guessEvents[0].entityId = oldId
    const restored = ilk10.rehydrateIlk10State(current, saved.nextState)
    expect(restored.foundIndexes).toEqual(saved.nextState.foundIndexes)
    expect(restored.guessEvents[0].entityId).toBe(currentId)
    expect(ilk10.applyIlk10Guess(current, restored, "Dimitrios Goutas", undefined, currentId).status).toBe("duplicate")
  })

  it("finds Kartal's new players and returns one identity for both forms of a name", () => {
    const q = originalEnrichedQuestions.find((item) => item.id === "verified-under-coach-goals-under-kartal")!
    const entries = JSON.parse(fs.readFileSync(path.join(artifactDir, "autocomplete", "player.json"), "utf8"))
    const pool = buildEntityAutocompletePool(q, decodeTrimmedAutocomplete(entries, "player"))
    const lookup = (query: string) => {
      const [top] = searchIlk10Suggestions(pool, query, 8)
      expect(top, query).toBeDefined()
      return resolveIlk10Suggestion(ilk10.getIlk10Candidates(q.answers), top)
    }

    expect(lookup("irfan kahveci")).toEqual(lookup("İrfan Can Kahveci"))
    expect(lookup("irfan kahveci").entityId).toBe(q.answers[1].entityId)
    expect(lookup("nihat kahveci").entityId).not.toBe(q.answers[1].entityId)
    expect(lookup("Vedat Muric")).toEqual(lookup("Vedat Muriqi"))
    expect(lookup("anderson talisca")).toEqual(lookup("talisca"))
    expect(searchIlk10Suggestions(pool, "anderson", 8).map((s) => s.label)).toContain("Anderson Talisca")
    for (const entry of q.belowCutoff!.entries) {
      expect(lookup(entry.value).entityId, entry.value).toBe(entry.entityId)
    }
    for (const [query, expected] of [
      ["anderson talisca", "1 gol"], ["Vedat Muriç", "7 gol"], ["Mason Greenwood", "4 gol"],
      ["Romelu Lukaku", "1 gol"], ["Nathan Ake", "0 gol"], ["Kojo Peprah Oppong", "0 gol"],
    ]) {
      const { guess, entityId } = lookup(query)
      const result = ilk10.applyIlk10Guess(q, ilk10.createInitialIlk10State(), guess, undefined, entityId)
      expect(result.status, query).toBe("incorrect")
      expect(ilk10.getIlk10MissDetails(q, result.guessEvent!)?.scoreLabel, query).toBe(expected)
    }
  })

  it("preserves the full player pool and order across compact files", () => {
    const dir = path.join(artifactDir, "autocomplete")
    const legacy = fs.readFileSync(path.join(dir, "player.json"), "utf8")
    const parts = Array.from({ length: PLAYER_PARTS }, (_, i) =>
      fs.readFileSync(path.join(dir, `player-${i}.json`), "utf8")
    )
    expect(parts.reduce((size, part) => size + Buffer.byteLength(part), 0)).toBeLessThan(Buffer.byteLength(legacy))
    const entries = parts.flatMap((part) => (JSON.parse(part) as PlayerEntry[]).map(expandPlayer))
    expect(entries).toEqual(JSON.parse(legacy))
    const indexed = decodeTrimmedAutocomplete(entries, "player")
    expect(indexed.every((row) => row.normalizedLabel === ilk10.normalizeIlk10Answer(row.label))).toBe(true)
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
          const label = entry.label as string
          const normalizedLabel = ilk10.normalizeIlk10Answer(label)
          const labelTokens = new Set(getSearchTokens(label))
          const seenNormalized = new Set<string>()
          expect(aliases.length).toBeGreaterThan(0)
          expect(aliases).not.toContain(label)
          for (const alias of aliases) {
            const normalizedAlias = ilk10.normalizeIlk10Answer(alias)
            expect(normalizedAlias).not.toBe("")
            expect(normalizedAlias).not.toBe(normalizedLabel)
            expect(labelTokens.has(normalizedAlias)).toBe(false)
            expect(seenNormalized.has(normalizedAlias)).toBe(false)
            seenNormalized.add(normalizedAlias)
          }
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
        const expectedAliases = trimAutocompleteSuggestion(originalPool[i]).aliases ?? []
        expect(decodedPool[i].aliases).toEqual(expectedAliases)

        // Every original alias (including pruned normalized-duplicate and label-token aliases)
        // must still match this suggestion in getSuggestionMatchRank.
        for (const originalAlias of originalPool[i].aliases) {
          const normalizedAlias = ilk10.normalizeIlk10Answer(originalAlias)
          if (!normalizedAlias) continue
          expect(getSuggestionMatchRank(decodedPool[i], normalizedAlias)).not.toBeNull()
        }
      }

      if (entityType === "player") {
        const totalTrimmedAliases = rawEntries.reduce(
          (sum, entry) => sum + (Array.isArray(entry.aliases) ? entry.aliases.length : 0),
          0
        )
        // Allow one extra spelling per merged identity. Redundant aliases are still pruned above.
        expect(totalTrimmedAliases).toBeLessThan(300 + ILK10_MERGED_PLAYER_IDS.size)
        expect(totalTrimmedAliases).toBeGreaterThan(0)
      }

      for (const query of queriesByEntity[entityType]) {
        expect(rankTopSuggestions(decodedPool, query)).toEqual(rankTopSuggestions(originalPool, query))
      }
    }
  })

  it("preserves distinct nicknames, multi-word aliases, and diacritic-distinct aliases while preserving exact and substring matches", () => {
    const trimmed = trimAutocompleteSuggestion({
      id: "player:test-1",
      label: "Abdelzaher El Saka",
      labelWithMeta: "Abdelzaher El Saka",
      aliases: [
        "Abdelzaher El Saka", // exact label duplicate
        "ABDELZAHER EL SAKA", // normalized label duplicate
        "Saka", // single label token duplicate
        "El Saka", // multi-word nickname (must keep)
        "Saka Pasa", // distinct nickname (must keep)
        "Saka Paşa", // normalized duplicate of previous alias (must drop)
        "Ødegaard", // diacritic-distinct alias normalizing to ODEGAARD (must keep)
      ],
    })

    expect(trimmed.aliases).toEqual(["El Saka", "Saka Pasa", "Ødegaard"])

    const decoded = decodeTrimmedAutocomplete([trimmed], "player")
    // Exact matching works for label, normalized-duplicate of label, and every kept distinct alias
    expect(getExactMatchingSuggestions(decoded, ilk10.normalizeIlk10Answer("Abdelzaher El Saka"))).toHaveLength(1)
    expect(getExactMatchingSuggestions(decoded, ilk10.normalizeIlk10Answer("El Saka"))).toHaveLength(1)
    expect(getExactMatchingSuggestions(decoded, ilk10.normalizeIlk10Answer("Saka Paşa"))).toHaveLength(1)
    expect(getExactMatchingSuggestions(decoded, ilk10.normalizeIlk10Answer("Odegaard"))).toHaveLength(1)
    // Substring & token matching still works for pruned label tokens ("Saka") and kept aliases ("Pasa")
    expect(getSuggestionMatchRank(decoded[0], ilk10.normalizeIlk10Answer("Saka"))).not.toBeNull()
    expect(getSuggestionMatchRank(decoded[0], ilk10.normalizeIlk10Answer("Pasa"))).not.toBeNull()
  })

  it("emits a compact entity-types.json schedule matching every golden daily payload", () => {
    const schedulePath = path.join(artifactDir, "entity-types.json")
    expect(fs.existsSync(schedulePath)).toBe(true)

    const rawSchedule = fs.readFileSync(schedulePath, "utf8")
    expect(Buffer.byteLength(rawSchedule, "utf8")).toBeLessThan(10_000)

    const schedule = JSON.parse(rawSchedule) as Ilk10EntityTypeSchedule
    expect(schedule.defaultEntityType).toBe("player")

    const golden = JSON.parse(fs.readFileSync(GOLDEN_ILK10_PATH, "utf8")) as Record<string, string>
    const dailyDir = path.join(artifactDir, "daily")
    for (const dateKey of Object.keys(golden)) {
      const payload = JSON.parse(fs.readFileSync(path.join(dailyDir, `${dateKey}.json`), "utf8")) as Ilk10DailyPayload
      expect(getScheduledEntityType(schedule, dateKey)).toBe(payload.question.entityType)
    }
    expect(getScheduledEntityType(schedule, "1999-01-01")).toBeNull()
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
