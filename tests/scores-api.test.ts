import fs from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"

type ScoresHandler = (context: {
  request: Request
  env: { DB: unknown; ASSETS?: unknown }
}) => Promise<Response>

let onRequestGet: ScoresHandler
let onRequestPost: ScoresHandler

async function loadScoresHandlers() {
  if (!onRequestGet || !onRequestPost) {
    const scoresModulePath = "../functions/api/scores"
    const mod = (await import(scoresModulePath)) as {
      onRequestGet: ScoresHandler
      onRequestPost: ScoresHandler
    }
    onRequestGet = mod.onRequestGet
    onRequestPost = mod.onRequestPost
  }
}

const require = createRequire(import.meta.url)

interface SqliteStatement {
  run(...params: unknown[]): { changes: number; lastInsertRowid: number }
  all(...params: unknown[]): unknown[]
}

interface SqliteDatabase {
  exec(sql: string): void
  prepare(sql: string): SqliteStatement
  close(): void
}

const { DatabaseSync } = require("node:sqlite") as {
  DatabaseSync: new (location: string) => SqliteDatabase
}

const MIGRATIONS_DIR = path.join(__dirname, "..", "migrations")

function readMigration(filename: string): string {
  return fs.readFileSync(path.join(MIGRATIONS_DIR, filename), "utf8")
}

function createD1Adapter(db: SqliteDatabase) {
  return {
    prepare(sql: string) {
      let boundParams: unknown[] = []
      const stmt = {
        bind(...params: unknown[]) {
          boundParams = params
          return stmt
        },
        async run() {
          const result = db.prepare(sql).run(...boundParams)
          return {
            success: true,
            meta: { changes: Number(result.changes) },
          }
        },
        async all<T>() {
          const results = db.prepare(sql).all(...boundParams) as T[]
          return { success: true, results }
        },
      }
      return stmt
    },
  }
}

function createMigratedDb(withOwnership = true): SqliteDatabase {
  const db = new DatabaseSync(":memory:")
  db.exec(readMigration("0001_create_scores.sql"))
  db.exec(readMigration("0002_harden_scores_and_add_ilk10.sql"))
  db.exec(readMigration("0003_add_leaderboard_order_indexes.sql"))
  if (withOwnership) db.exec(readMigration("0005_harden_scores_ownership.sql"))
  return db
}

type AssetMap = Record<string, { status?: number; body: string; contentType?: string }>

function createAssetsFetcher(assets: AssetMap) {
  return {
    async fetch(input: RequestInfo | URL) {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url)
      const entry = assets[url.pathname]
      if (!entry) {
        return new Response("Not Found", { status: 404 })
      }
      return new Response(entry.body, {
        status: entry.status ?? 200,
        headers: { "content-type": entry.contentType ?? "application/json" },
      })
    },
  }
}

describe("/api/scores invariants and canonical leaderboard headers", () => {
  let db: SqliteDatabase
  let d1: ReturnType<typeof createD1Adapter>

  const postScore = async (payload: Record<string, unknown>, assets?: AssetMap) => {
    const request = new Request("https://play.otaliptus.com/api/scores", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ device_id: crypto.randomUUID(), ...payload }),
    })
    return onRequestPost({
      request,
      env: {
        DB: d1,
        ...(assets ? { ASSETS: createAssetsFetcher(assets) } : {}),
      },
    } as never)
  }

  const getScores = async (game: "ilk11" | "ilk10", date: string, assets?: AssetMap) => {
    const request = new Request(
      `https://play.otaliptus.com/api/scores?game=${encodeURIComponent(game)}&date=${encodeURIComponent(date)}`,
      { method: "GET" },
    )
    return onRequestGet({
      request,
      env: {
        DB: d1,
        ...(assets ? { ASSETS: createAssetsFetcher(assets) } : {}),
      },
    } as never)
  }

  beforeAll(async () => {
    await loadScoresHandlers()
  })

  beforeEach(() => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-11T12:00:00Z"))
    db = createMigratedDb()
    d1 = createD1Adapter(db)
  })

  afterEach(() => {
    db.close()
    vi.restoreAllMocks()
  })

  it("supports pre-0005 D1 during rollout without replacing other players' scores", async () => {
    db.close()
    db = createMigratedDb(false)
    d1 = createD1Adapter(db)
    const common = { nickname: "A", game_date: "2026-12-11", is_complete: true }
    const eleven = { ...common, game: "ilk11", difficulty: "easy", game_id: 1, match_name: "M", solved: 11,
      total_attempts: 15, failed: 0 }
    const ten = { ...common, game: "ilk10", question_id: "q", question_label: "Q", found: 10, lives_used: 3 }
    expect((await postScore(eleven)).status).toBe(200)
    expect((await postScore(ten)).status).toBe(200)
    expect((await postScore({ ...eleven, total_attempts: 11 })).status).toBe(400)
    expect((await postScore({ ...ten, lives_used: 0 })).status).toBe(400)
    expect(db.prepare("SELECT total_attempts FROM scores").all()).toEqual([{ total_attempts: 15 }])
    expect(db.prepare("SELECT lives_used FROM ilk10_scores").all()).toEqual([{ lives_used: 3 }])
    db.exec(readMigration("0005_harden_scores_ownership.sql"))
    expect((await postScore(eleven)).status).toBe(200)
    expect((await postScore(ten)).status).toBe(200)
  })

  describe("ilk11 score invariants", () => {
    it("rejects impossible ilk11 canary payload with HTTP 400 and never stores or surfaces spoofed match_name", async () => {
      const spoofIlk11Res = await postScore({
        game: "ilk11",
        nickname: "canary_user",
        game_date: "2026-12-11",
        difficulty: "easy",
        game_id: 1001,
        match_name: "SPOOFED_MATCH_TITLE_CANARY",
        solved: 11,
        total_attempts: 0,
        failed: 0,
        is_complete: true,
      })
      expect(spoofIlk11Res.status).toBe(400)

      const getRes = await getScores("ilk11", "2026-12-11")
      expect(getRes.status).toBe(200)
      const body = (await getRes.json()) as {
        matches: { easy: string | null; hard: string | null }
        rankings: unknown[]
      }
      expect(body.matches).toEqual({ easy: null, hard: null })
      expect(body.rankings).toHaveLength(0)
    })

    it.each([
      {
        name: "solved + failed > 11",
        overrides: { solved: 7, failed: 5, total_attempts: 47, is_complete: false },
      },
      {
        name: "total_attempts < solved + failed * 8",
        overrides: { solved: 10, failed: 1, total_attempts: 17, is_complete: true },
      },
      {
        name: "total_attempts > 88",
        overrides: { solved: 11, failed: 0, total_attempts: 89, is_complete: true },
      },
      {
        name: "is_complete true when solved + failed < 11",
        overrides: { solved: 10, failed: 0, total_attempts: 15, is_complete: true },
      },
      {
        name: "is_complete false when solved + failed === 11",
        overrides: { solved: 11, failed: 0, total_attempts: 11, is_complete: false },
      },
      {
        name: "non-boolean is_complete",
        overrides: { solved: 11, failed: 0, total_attempts: 11, is_complete: "true" },
      },
    ])("rejects invalid ilk11 payload: $name", async ({ overrides }) => {
      const res = await postScore({
        game: "ilk11",
        nickname: "tester",
        game_date: "2026-12-11",
        difficulty: "easy",
        game_id: 1001,
        match_name: "Galatasaray - Fenerbahce 2024",
        ...overrides,
      })
      expect(res.status).toBe(400)
    })

    it("accepts legitimate complete and partial ilk11 submissions", async () => {
      const perfect = await postScore({
        game: "ilk11",
        nickname: "alice",
        game_date: "2026-12-11",
        difficulty: "easy",
        game_id: 1001,
        match_name: "Galatasaray - Fenerbahce 2024",
        solved: 11,
        total_attempts: 11,
        failed: 0,
        is_complete: true,
      })
      expect(perfect.status).toBe(200)

      const withFailures = await postScore({
        game: "ilk11",
        nickname: "bob",
        game_date: "2026-12-11",
        difficulty: "hard",
        game_id: 1002,
        match_name: "Besiktas - Trabzonspor 2019",
        solved: 8,
        total_attempts: 32,
        failed: 3,
        is_complete: true,
      })
      expect(withFailures.status).toBe(200)

      const partial = await postScore({
        game: "ilk11",
        nickname: "carol",
        game_date: "2026-12-11",
        difficulty: "easy",
        game_id: 1001,
        match_name: "Galatasaray - Fenerbahce 2024",
        solved: 5,
        total_attempts: 15,
        failed: 1,
        is_complete: false,
      })
      expect(partial.status).toBe(200)
    })
  })

  describe("ilk10 score invariants", () => {
    it("rejects impossible ilk10 canary payload with HTTP 400 and never stores or surfaces spoofed question_label", async () => {
      const spoofIlk10Res = await postScore({
        game: "ilk10",
        nickname: "canary_ilk10",
        game_date: "2026-12-11",
        question_id: "q-canary",
        question_label: "SPOOFED_QUESTION_LABEL_CANARY",
        found: 0,
        lives_used: 0,
        is_complete: true,
      })
      expect(spoofIlk10Res.status).toBe(400)

      const getRes = await getScores("ilk10", "2026-12-11")
      expect(getRes.status).toBe(200)
      const body = (await getRes.json()) as {
        question_label: string | null
        rankings: unknown[]
      }
      expect(body.question_label).toBeNull()
      expect(body.rankings).toHaveLength(0)
    })

    it.each([
      {
        name: "unfinished game with lives remaining",
        overrides: { found: 6, lives_used: 2, is_complete: false },
      },
      {
        name: "found === 10 with is_complete false",
        overrides: { found: 10, lives_used: 1, is_complete: false },
      },
      {
        name: "found < 10 with lives_used === 5 and is_complete true",
        overrides: { found: 9, lives_used: 5, is_complete: true },
      },
      {
        name: "non-boolean is_complete",
        overrides: { found: 10, lives_used: 0, is_complete: 1 },
      },
    ])("rejects invalid ilk10 payload: $name", async ({ overrides }) => {
      const res = await postScore({
        game: "ilk10",
        nickname: "tester",
        game_date: "2026-12-11",
        question_id: "q-1",
        question_label: "En çok gol atan 10 oyuncu",
        ...overrides,
      })
      expect(res.status).toBe(400)
    })

    it("keeps a single daily result per device across question changes", async () => {
      const result = {
        device_id: crypto.randomUUID(), game: "ilk10", nickname: "Ali", game_date: "2026-12-11",
        question_id: "q-1", question_label: "Soru", found: 10, lives_used: 2, is_complete: true,
      }
      expect((await postScore(result)).status).toBe(200)
      expect((await postScore({ ...result, question_id: "q-2" })).status).toBe(409)
      expect(db.prepare("SELECT question_id FROM ilk10_scores").all()).toEqual([{ question_id: "q-1" }])
    })

    it("uses the published question for new results when daily data is available", async () => {
      const assets = {
        "/data/ilk10/daily/2026-12-11.json": {
          body: JSON.stringify({ dateKey: "2026-12-11", question: { id: "q-2", shortLabel: "Goller" } }),
        },
      }
      const result = {
        game: "ilk10", nickname: "Ali", game_date: "2026-12-11",
        question_id: "q-2", question_label: "Soru", found: 10, lives_used: 2, is_complete: true,
      }
      expect((await postScore({ ...result, question_id: "q-1" }, assets)).status).toBe(400)
      expect((await postScore(result, assets)).status).toBe(200)
      expect(db.prepare("SELECT question_id, question_label FROM ilk10_scores").all()).toEqual([
        { question_id: "q-2", question_label: "Goller" },
      ])
    })

    it("accepts legitimate winning and out-of-lives ilk10 submissions", async () => {
      const win = await postScore({
        game: "ilk10",
        nickname: "alice",
        game_date: "2026-12-11",
        question_id: "q-1",
        question_label: "En çok gol atan 10 oyuncu",
        found: 10,
        lives_used: 2,
        is_complete: true,
      })
      expect(win.status).toBe(200)

      const loss = await postScore({
        game: "ilk10",
        nickname: "bob",
        game_date: "2026-12-11",
        question_id: "q-1",
        question_label: "En çok gol atan 10 oyuncu",
        found: 7,
        lives_used: 5,
        is_complete: false,
      })
      expect(loss.status).toBe(200)
    })
  })

  describe("canonical leaderboard headers", () => {
    it("resolves ilk11 matches from trusted static daily JSON and ignores client-supplied match_name", async () => {
      const validWithSpoofedHeader = await postScore({
        game: "ilk11",
        nickname: "attacker",
        game_date: "2026-12-11",
        difficulty: "easy",
        game_id: 1001,
        match_name: "SPOOFED_MATCH_TITLE_CANARY",
        solved: 11,
        total_attempts: 11,
        failed: 0,
        is_complete: true,
      })
      expect(validWithSpoofedHeader.status).toBe(200)

      const assets: AssetMap = {
        "/data/daily/2026-12-11.json": {
          body: JSON.stringify({
            v: 1,
            dateKey: "2026-12-11",
            ilk11: {
              easy: { game: "Galatasaray - Fenerbahce 2024" },
              hard: { game: "Bursaspor - Eskisehirspor 2012" },
            },
          }),
        },
      }

      const res = await getScores("ilk11", "2026-12-11", assets)
      expect(res.status).toBe(200)
      const body = (await res.json()) as {
        matches: { easy: string | null; hard: string | null }
        rankings: Array<{ nickname: string }>
      }
      expect(body.matches).toEqual({
        easy: "Galatasaray - Fenerbahce 2024",
        hard: "Bursaspor - Eskisehirspor 2012",
      })
      expect(body.rankings).toHaveLength(1)
      expect(body.rankings[0].nickname).toBe("attacker")
    })

    it("resolves ilk10 question_label from trusted static daily JSON and ignores client-supplied question_label", async () => {
      const validWithSpoofedHeader = await postScore({
        game: "ilk10",
        nickname: "attacker",
        game_date: "2026-12-11",
        question_id: "q-1",
        question_label: "SPOOFED_QUESTION_LABEL_CANARY",
        found: 10,
        lives_used: 0,
        is_complete: true,
      })
      expect(validWithSpoofedHeader.status).toBe(200)

      const assets: AssetMap = {
        "/data/ilk10/daily/2026-12-11.json": {
          body: JSON.stringify({
            dateKey: "2026-12-11",
            dayIndex: 100,
            question: {
              id: "q-1",
              shortLabel: "Süper Lig gol kralları",
            },
          }),
        },
      }

      const res = await getScores("ilk10", "2026-12-11", assets)
      expect(res.status).toBe(200)
      const body = (await res.json()) as {
        question_label: string | null
        rankings: Array<{ nickname: string }>
      }
      expect(body.question_label).toBe("Süper Lig gol kralları")
      expect(body.rankings).toHaveLength(1)
      expect(body.rankings[0].nickname).toBe("attacker")
    })

    it("returns null headers for historical dates without static daily files or on non-JSON fallback", async () => {
      vi.mocked(Date.now).mockReturnValue(Date.parse("2025-01-01T12:00:00Z"))
      await postScore({
        game: "ilk11",
        nickname: "hist_user",
        game_date: "2025-01-01",
        difficulty: "easy",
        game_id: 1,
        match_name: "UNTRUSTED_HISTORICAL_TITLE",
        solved: 11,
        total_attempts: 11,
        failed: 0,
        is_complete: true,
      })
      await postScore({
        game: "ilk10",
        nickname: "hist_user",
        game_date: "2025-01-01",
        question_id: "q-old",
        question_label: "UNTRUSTED_HISTORICAL_LABEL",
        found: 10,
        lives_used: 0,
        is_complete: true,
      })

      vi.mocked(Date.now).mockReturnValue(Date.parse("2026-12-11T12:00:00Z"))
      const htmlFallbackAssets: AssetMap = {
        "/data/daily/2025-01-01.json": {
          status: 200,
          contentType: "text/html",
          body: "<!doctype html><html><body>Not found</body></html>",
        },
      }

      const ilk11Res = await getScores("ilk11", "2025-01-01", htmlFallbackAssets)
      const ilk11Body = (await ilk11Res.json()) as {
        matches: { easy: string | null; hard: string | null }
      }
      expect(ilk11Body.matches).toEqual({ easy: null, hard: null })

      const ilk10Res = await getScores("ilk10", "2025-01-01", htmlFallbackAssets)
      const ilk10Body = (await ilk10Res.json()) as { question_label: string | null }
      expect(ilk10Body.question_label).toBeNull()
    })
  })

  describe("SQLite schema constraints and migration 0005", () => {
    it("enforces ilk11 and ilk10 invariants directly via SQLite CHECK constraints", () => {
      expect(() =>
        db
          .prepare(
            `INSERT INTO scores (device_id, nickname, game_date, difficulty, game_id, match_name, solved, total_attempts, failed, is_complete)
             VALUES ('123e4567-e89b-12d3-a456-426614174000', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run("bad1", "2026-12-11", "easy", 1, "Match", 11, 0, 0, 1),
      ).toThrow(/CHECK constraint failed/i)

      expect(() =>
        db
          .prepare(
            `INSERT INTO scores (device_id, nickname, game_date, difficulty, game_id, match_name, solved, total_attempts, failed, is_complete)
             VALUES ('123e4567-e89b-12d3-a456-426614174000', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run("bad2", "2026-12-11", "easy", 1, "Match", 10, 10, 0, 1),
      ).toThrow(/CHECK constraint failed/i)

      expect(() =>
        db
          .prepare(
            `INSERT INTO ilk10_scores (device_id, nickname, game_date, question_id, question_label, found, lives_used, is_complete)
             VALUES ('123e4567-e89b-12d3-a456-426614174000', ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run("bad3", "2026-12-11", "q-1", "Label", 0, 0, 1),
      ).toThrow(/CHECK constraint failed/i)

      expect(() =>
        db
          .prepare(
            `INSERT INTO ilk10_scores (device_id, nickname, game_date, question_id, question_label, found, lives_used, is_complete)
             VALUES ('123e4567-e89b-12d3-a456-426614174000', ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run("bad4", "2026-12-11", "q-1", "Label", 5, 2, 0),
      ).toThrow(/CHECK constraint failed/i)
    })

    it("filters legacy invalid rows during migration 0005 while preserving valid rows and recreating indexes", () => {
      const legacyDb = new DatabaseSync(":memory:")
      legacyDb.exec(readMigration("0001_create_scores.sql"))
      legacyDb.exec(readMigration("0002_harden_scores_and_add_ilk10.sql"))
      legacyDb.exec(readMigration("0003_add_leaderboard_order_indexes.sql"))

      // Seed valid and invalid rows under the old schema
      legacyDb
        .prepare(
          `INSERT INTO scores (nickname, game_date, difficulty, game_id, match_name, solved, total_attempts, failed, is_complete)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run("valid_11", "2026-12-10", "easy", 10, "Match A", 11, 15, 0, 1)
      legacyDb
        .prepare(
          `INSERT INTO scores (nickname, game_date, difficulty, game_id, match_name, solved, total_attempts, failed, is_complete)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run("cheater_11", "2026-12-10", "easy", 10, "Spoof", 11, 0, 0, 1)

      legacyDb
        .prepare(
          `INSERT INTO ilk10_scores (nickname, game_date, question_id, question_label, found, lives_used, is_complete)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run("valid_10", "2026-12-10", "q1", "Q1", 10, 1, 1)
      legacyDb
        .prepare(
          `INSERT INTO ilk10_scores (nickname, game_date, question_id, question_label, found, lives_used, is_complete)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run("cheater_10", "2026-12-10", "q1", "Spoof", 0, 0, 1)

      // Apply migration 0005
      legacyDb.exec(readMigration("0005_harden_scores_ownership.sql"))

      expect(legacyDb.prepare("SELECT nickname FROM scores_archive_0005").all()).toEqual([{ nickname: "cheater_11" }])
      expect(legacyDb.prepare("SELECT nickname FROM ilk10_scores_archive_0005").all()).toEqual([{ nickname: "cheater_10" }])

      const remainingScores = legacyDb.prepare("SELECT nickname FROM scores").all() as Array<{ nickname: string }>
      expect(remainingScores).toEqual([{ nickname: "valid_11" }])

      const remainingIlk10 = legacyDb.prepare("SELECT nickname FROM ilk10_scores").all() as Array<{ nickname: string }>
      expect(remainingIlk10).toEqual([{ nickname: "valid_10" }])

      const indexes = (
        legacyDb
          .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name LIKE 'idx_%'")
          .all() as Array<{ name: string }>
      ).map((row) => row.name)
      expect(indexes).toEqual(
        expect.arrayContaining([
          "idx_scores_date",
          "idx_scores_leaderboard",
          "idx_ilk10_scores_date",
          "idx_ilk10_scores_leaderboard",
        ]),
      )
      legacyDb.close()
    })
  })
})
