import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { submitScore } from "@/lib/leaderboard"

const DEVICE_A = "11111111-1111-4111-8111-111111111111"
const DEVICE_B = "22222222-2222-4222-8222-222222222222"
const DAY_MS = 86_400_000

type ScoresModule = {
  onRequestPost: (context: { env: { DB?: MockD1Database }; request: Request }) => Promise<Response>
  onRequestGet: (context: { env: { DB?: MockD1Database }; request: Request }) => Promise<Response>
}

interface Ilk11Row {
  id: number
  device_id: string
  nickname: string
  game_date: string
  difficulty: "easy" | "hard"
  game_id: number
  match_name: string
  solved: number
  total_attempts: number
  failed: number
  is_complete: number
  submitted_at: string
}

interface Ilk10Row {
  id: number
  device_id: string
  nickname: string
  game_date: string
  question_id: string
  question_label: string
  found: number
  lives_used: number
  is_complete: number
  submitted_at: string
}

function turkeyDateKey(time: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(time))
}

class MockD1Database {
  scores: Ilk11Row[] = []
  ilk10Scores: Ilk10Row[] = []
  private nextId = 1

  prepare(sql: string) {
    const normalized = sql.replace(/\s+/g, " ").trim()
    return {
      bind: (...params: unknown[]) => ({
        run: async () => {
          if (/INSERT\s+OR\s+REPLACE/i.test(normalized)) {
            throw new Error("INSERT OR REPLACE is forbidden")
          }

          if (normalized.startsWith("INSERT INTO scores ")) {
            expect(normalized).toContain("ON CONFLICT(device_id, game_date, difficulty) DO NOTHING")
            const [
              device_id,
              nickname,
              game_date,
              difficulty,
              game_id,
              match_name,
              solved,
              total_attempts,
              failed,
              is_complete,
            ] = params as [
              string,
              string,
              string,
              "easy" | "hard",
              number,
              string,
              number,
              number,
              number,
              number,
            ]
            const duplicate = this.scores.some(
              (r) => r.device_id === device_id && r.game_date === game_date && r.difficulty === difficulty
            )
            if (duplicate) {
              return { success: true, meta: { changes: 0 } }
            }
            const id = this.nextId++
            this.scores.push({
              id,
              device_id,
              nickname,
              game_date,
              difficulty,
              game_id,
              match_name,
              solved,
              total_attempts,
              failed,
              is_complete,
              submitted_at: `2026-12-12 10:00:${String(id).padStart(2, "0")}`,
            })
            return { success: true, meta: { changes: 1 } }
          }

          if (normalized.startsWith("INSERT INTO ilk10_scores ")) {
            expect(normalized).toContain("ON CONFLICT(device_id, game_date, question_id) DO NOTHING")
            const [
              device_id,
              nickname,
              game_date,
              question_id,
              question_label,
              found,
              lives_used,
              is_complete,
            ] = params as [string, string, string, string, string, number, number, number]
            const duplicate = this.ilk10Scores.some(
              (r) => r.device_id === device_id && r.game_date === game_date && r.question_id === question_id
            )
            if (duplicate) {
              return { success: true, meta: { changes: 0 } }
            }
            const id = this.nextId++
            this.ilk10Scores.push({
              id,
              device_id,
              nickname,
              game_date,
              question_id,
              question_label,
              found,
              lives_used,
              is_complete,
              submitted_at: `2026-12-12 10:00:${String(id).padStart(2, "0")}`,
            })
            return { success: true, meta: { changes: 1 } }
          }

          throw new Error(`Unexpected SQL in run(): ${normalized}`)
        },
        all: async <T = unknown>() => {
          if (normalized.includes("FROM scores WHERE game_date = ? AND difficulty = ?")) {
            const [date, difficulty, limit] = params as [string, "easy" | "hard", number]
            const rows = this.scores
              .filter((r) => r.game_date === date && r.difficulty === difficulty)
              .sort(
                (a, b) =>
                  b.is_complete - a.is_complete ||
                  b.solved - a.solved ||
                  a.total_attempts - b.total_attempts ||
                  a.submitted_at.localeCompare(b.submitted_at)
              )
              .slice(0, limit)
              .map(({ device_id: _omitted, ...rest }) => rest)
            return { results: rows as T[] }
          }

          if (normalized.includes("FROM ilk10_scores WHERE game_date = ?")) {
            const [date, limit] = params as [string, number]
            const rows = this.ilk10Scores
              .filter((r) => r.game_date === date)
              .sort(
                (a, b) =>
                  b.is_complete - a.is_complete ||
                  b.found - a.found ||
                  a.lives_used - b.lives_used ||
                  a.submitted_at.localeCompare(b.submitted_at)
              )
              .slice(0, limit)
              .map(({ device_id: _omitted, ...rest }) => rest)
            return { results: rows as T[] }
          }

          throw new Error(`Unexpected SQL in all(): ${normalized}`)
        },
      }),
    }
  }
}

async function loadScoresModule(): Promise<ScoresModule> {
  const modulePath = "../functions/api/scores"
  return (await import(modulePath)) as ScoresModule
}

function makePostRequest(body: Record<string, unknown>): Request {
  return new Request("https://example.com/api/scores", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
}

function makeGetRequest(game: string, date: string): Request {
  return new Request(`https://example.com/api/scores?game=${encodeURIComponent(game)}&date=${encodeURIComponent(date)}`)
}

describe("functions/api/scores", () => {
  let mod: ScoresModule
  let db: MockD1Database
  let todayTR: string

  beforeEach(async () => {
    mod = await loadScoresModule()
    db = new MockD1Database()
    todayTR = turkeyDateKey(Date.now())
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("preserves original ilk11 score when a second device submits with the same nickname", async () => {
    const firstRes = await mod.onRequestPost({
      env: { DB: db },
      request: makePostRequest({
        game: "ilk11",
        device_id: DEVICE_A,
        nickname: "playerA",
        game_date: todayTR,
        difficulty: "easy",
        game_id: 1,
        match_name: "Test Match",
        solved: 11,
        total_attempts: 11,
        failed: 0,
        is_complete: true,
      }),
    })
    expect(firstRes.status).toBe(200)

    const secondRes = await mod.onRequestPost({
      env: { DB: db },
      request: makePostRequest({
        game: "ilk11",
        device_id: DEVICE_B,
        nickname: "playerA",
        game_date: todayTR,
        difficulty: "easy",
        game_id: 1,
        match_name: "Test Match",
        solved: 0,
        total_attempts: 200,
        failed: 100,
        is_complete: false,
      }),
    })
    expect(secondRes.status).toBe(200)

    const getRes = await mod.onRequestGet({
      env: { DB: db },
      request: makeGetRequest("ilk11", todayTR),
    })
    expect(getRes.status).toBe(200)
    const data = (await getRes.json()) as {
      game: string
      date: string
      rankings: Array<Record<string, unknown>>
    }

    expect(data.rankings).toHaveLength(2)
    expect(data.rankings[0]).toMatchObject({
      game: "ilk11",
      rank: 1,
      nickname: "playerA",
      difficulty: "easy",
      solved: 11,
      total_attempts: 11,
      failed: 0,
      is_complete: true,
    })
    expect(data.rankings[1]).toMatchObject({
      game: "ilk11",
      rank: 2,
      nickname: "playerA",
      difficulty: "easy",
      solved: 0,
      total_attempts: 200,
      failed: 100,
      is_complete: false,
    })
    for (const entry of data.rankings) {
      expect(entry).not.toHaveProperty("device_id")
    }
  })

  it("rejects duplicate ilk11 submission from the same device_id with HTTP 409 without overwriting", async () => {
    const firstRes = await mod.onRequestPost({
      env: { DB: db },
      request: makePostRequest({
        game: "ilk11",
        device_id: DEVICE_A,
        nickname: "playerA",
        game_date: todayTR,
        difficulty: "easy",
        game_id: 1,
        match_name: "Test Match",
        solved: 11,
        total_attempts: 15,
        failed: 0,
        is_complete: true,
      }),
    })
    expect(firstRes.status).toBe(200)

    const dupRes = await mod.onRequestPost({
      env: { DB: db },
      request: makePostRequest({
        game: "ilk11",
        device_id: DEVICE_A,
        nickname: "playerA",
        game_date: todayTR,
        difficulty: "easy",
        game_id: 1,
        match_name: "Test Match",
        solved: 11,
        total_attempts: 11,
        failed: 0,
        is_complete: true,
      }),
    })
    expect(dupRes.status).toBe(409)

    // Same device can still submit for a different difficulty on the same date.
    const hardRes = await mod.onRequestPost({
      env: { DB: db },
      request: makePostRequest({
        game: "ilk11",
        device_id: DEVICE_A,
        nickname: "playerA",
        game_date: todayTR,
        difficulty: "hard",
        game_id: 2,
        match_name: "Hard Match",
        solved: 10,
        total_attempts: 20,
        failed: 1,
        is_complete: false,
      }),
    })
    expect(hardRes.status).toBe(200)

    const getRes = await mod.onRequestGet({
      env: { DB: db },
      request: makeGetRequest("ilk11", todayTR),
    })
    const data = (await getRes.json()) as { rankings: Array<Record<string, unknown>> }
    const easyEntries = data.rankings.filter((r) => r.difficulty === "easy")
    expect(easyEntries).toHaveLength(1)
    expect(easyEntries[0].total_attempts).toBe(15)
  })

  it("preserves original ilk10 score when a second device submits with the same nickname", async () => {
    const firstRes = await mod.onRequestPost({
      env: { DB: db },
      request: makePostRequest({
        game: "ilk10",
        device_id: DEVICE_A,
        nickname: "playerB",
        game_date: todayTR,
        question_id: "q1",
        question_label: "Top 10 Scorers",
        found: 10,
        lives_used: 0,
        is_complete: true,
      }),
    })
    expect(firstRes.status).toBe(200)

    const secondRes = await mod.onRequestPost({
      env: { DB: db },
      request: makePostRequest({
        game: "ilk10",
        device_id: DEVICE_B,
        nickname: "playerB",
        game_date: todayTR,
        question_id: "q1",
        question_label: "Top 10 Scorers",
        found: 0,
        lives_used: 5,
        is_complete: false,
      }),
    })
    expect(secondRes.status).toBe(200)

    const getRes = await mod.onRequestGet({
      env: { DB: db },
      request: makeGetRequest("ilk10", todayTR),
    })
    expect(getRes.status).toBe(200)
    const data = (await getRes.json()) as { rankings: Array<Record<string, unknown>> }
    expect(data.rankings).toHaveLength(2)
    expect(data.rankings[0]).toMatchObject({
      game: "ilk10",
      rank: 1,
      nickname: "playerB",
      found: 10,
      lives_used: 0,
      is_complete: true,
    })
    expect(data.rankings[1]).toMatchObject({
      game: "ilk10",
      rank: 2,
      nickname: "playerB",
      found: 0,
      lives_used: 5,
      is_complete: false,
    })
    for (const entry of data.rankings) {
      expect(entry).not.toHaveProperty("device_id")
    }
  })

  it("rejects duplicate ilk10 submission from the same device_id with HTTP 409", async () => {
    const payload = {
      game: "ilk10",
      device_id: DEVICE_A,
      nickname: "playerB",
      game_date: todayTR,
      question_id: "q1",
      question_label: "Top 10 Scorers",
      found: 8,
      lives_used: 3,
      is_complete: false,
    }
    const firstRes = await mod.onRequestPost({ env: { DB: db }, request: makePostRequest(payload) })
    expect(firstRes.status).toBe(200)

    const dupRes = await mod.onRequestPost({
      env: { DB: db },
      request: makePostRequest({ ...payload, found: 10, lives_used: 0, is_complete: true }),
    })
    expect(dupRes.status).toBe(409)

    const getRes = await mod.onRequestGet({ env: { DB: db }, request: makeGetRequest("ilk10", todayTR) })
    const data = (await getRes.json()) as { rankings: Array<Record<string, unknown>> }
    expect(data.rankings).toHaveLength(1)
    expect(data.rankings[0].found).toBe(8)
  })

  it("rejects out-of-window game_date values with HTTP 400 and allows yesterday/today/tomorrow TR", async () => {
    for (const badDate of ["2020-01-01", "2099-01-01"]) {
      const ilk11Res = await mod.onRequestPost({
        env: { DB: db },
        request: makePostRequest({
          game: "ilk11",
          device_id: DEVICE_A,
          nickname: "playerA",
          game_date: badDate,
          difficulty: "easy",
          game_id: 1,
          match_name: "Test Match",
          solved: 11,
          total_attempts: 11,
          failed: 0,
          is_complete: true,
        }),
      })
      expect(ilk11Res.status).toBe(400)

      const ilk10Res = await mod.onRequestPost({
        env: { DB: db },
        request: makePostRequest({
          game: "ilk10",
          device_id: DEVICE_A,
          nickname: "playerB",
          game_date: badDate,
          question_id: "q1",
          question_label: "Top 10 Scorers",
          found: 10,
          lives_used: 0,
          is_complete: true,
        }),
      })
      expect(ilk10Res.status).toBe(400)
    }

    const now = Date.now()
    for (const allowedDate of [turkeyDateKey(now - DAY_MS), turkeyDateKey(now), turkeyDateKey(now + DAY_MS)]) {
      const res = await mod.onRequestPost({
        env: { DB: db },
        request: makePostRequest({
          game: "ilk11",
          device_id: DEVICE_A,
          nickname: "playerA",
          game_date: allowedDate,
          difficulty: "easy",
          game_id: 1,
          match_name: "Test Match",
          solved: 11,
          total_attempts: 11,
          failed: 0,
          is_complete: true,
        }),
      })
      expect(res.status).toBe(200)
    }

    // Historical GET requests remain allowed.
    const histGet = await mod.onRequestGet({
      env: { DB: db },
      request: makeGetRequest("ilk11", "2020-01-01"),
    })
    expect(histGet.status).toBe(200)
  })

  it("rejects missing or invalid device_id with HTTP 400", async () => {
    for (const badDeviceId of [undefined, "", "not-a-uuid", "zzzzzzzz-zzzz-zzzz-zzzz-zzzzzzzzzzzz", DEVICE_A + "0"]) {
      const ilk11Res = await mod.onRequestPost({
        env: { DB: db },
        request: makePostRequest({
          game: "ilk11",
          ...(badDeviceId !== undefined ? { device_id: badDeviceId } : {}),
          nickname: "playerA",
          game_date: todayTR,
          difficulty: "easy",
          game_id: 1,
          match_name: "Test Match",
          solved: 11,
          total_attempts: 11,
          failed: 0,
          is_complete: true,
        }),
      })
      expect(ilk11Res.status).toBe(400)

      const ilk10Res = await mod.onRequestPost({
        env: { DB: db },
        request: makePostRequest({
          game: "ilk10",
          ...(badDeviceId !== undefined ? { device_id: badDeviceId } : {}),
          nickname: "playerB",
          game_date: todayTR,
          question_id: "q1",
          question_label: "Top 10 Scorers",
          found: 10,
          lives_used: 0,
          is_complete: true,
        }),
      })
      expect(ilk10Res.status).toBe(400)
    }
  })

  it("submitScore treats HTTP 409 as already submitted", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      Response.json({ error: "Bu gün için skor zaten gönderildi" }, { status: 409 })
    )

    const result = await submitScore({
      game: "ilk11",
      device_id: DEVICE_A,
      nickname: "playerA",
      game_date: todayTR,
      difficulty: "easy",
      game_id: 1,
      match_name: "Test Match",
      solved: 11,
      total_attempts: 11,
      failed: 0,
      is_complete: true,
    })

    expect(result).toEqual({ success: true })
  })
})
