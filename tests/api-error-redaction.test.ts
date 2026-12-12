import { afterEach, describe, expect, it, vi } from "vitest"

type HandlerContext = {
  request: Request
  env: { DB?: unknown }
}

type ApiModule = {
  onRequestGet: (context: HandlerContext) => Promise<Response>
  onRequestPost: (context: HandlerContext) => Promise<Response>
}

async function loadScoresModule(): Promise<ApiModule> {
  const modulePath = "../functions/api/scores"
  return (await import(modulePath)) as ApiModule
}

async function loadLeaderboardModule(): Promise<ApiModule> {
  const modulePath = "../functions/api/leaderboard"
  return (await import(modulePath)) as ApiModule
}

function makeFailingDb(errorMessage: string) {
  return {
    prepare: () => ({
      bind: () => ({
        all: async () => {
          throw new Error(errorMessage)
        },
        run: async () => {
          throw new Error(errorMessage)
        },
      }),
    }),
  }
}

function makeSuccessDb() {
  return {
    prepare: () => ({
      bind: () => ({
        all: async () => ({ results: [] }),
        run: async () => ({ meta: { changes: 1 } }),
      }),
    }),
  }
}

function todayInIstanbul(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date())
}

const NON_OBJECT_JSON_PAYLOADS = ["null", "[]", "true", "123", '"str"']

afterEach(() => {
  vi.restoreAllMocks()
})

describe("functions/api/scores.ts error redaction and JSON validation", () => {
  it("redacts D1 error details on GET /api/scores while logging server-side", async () => {
    const { onRequestGet } = await loadScoresModule()
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})

    const res = await onRequestGet({
      request: new Request("https://local.test/api/scores?game=ilk11&date=2026-01-01"),
      env: { DB: makeFailingDb("CANARY_GET_ERR_209") },
    })

    expect(res.status).toBe(500)
    const text = await res.text()
    expect(text).not.toContain("CANARY_GET_ERR_209")
    expect(JSON.parse(text)).toEqual({ error: "Veritabanı hatası" })
    expect(errorSpy).toHaveBeenCalledWith("D1 query error:", "CANARY_GET_ERR_209")
  })

  it("redacts D1 error details on POST /api/scores while logging server-side", async () => {
    const { onRequestPost } = await loadScoresModule()
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})

    const res = await onRequestPost({
      request: new Request("https://local.test/api/scores", {
        method: "POST",
        body: JSON.stringify({
          game: "ilk11",
          nickname: "Ali",
          device_id: "123e4567-e89b-12d3-a456-426614174000",
          game_date: todayInIstanbul(),
          difficulty: "easy",
          game_id: 1,
          match_name: "GS - FB",
          solved: 11,
          total_attempts: 15,
          failed: 0,
          is_complete: true,
        }),
      }),
      env: { DB: makeFailingDb("CANARY_POST_ERR_209") },
    })

    expect(res.status).toBe(500)
    const text = await res.text()
    expect(text).not.toContain("CANARY_POST_ERR_209")
    expect(JSON.parse(text)).toEqual({ error: "Veritabanı hatası" })
    expect(errorSpy).toHaveBeenCalledWith("D1 insert error:", "CANARY_POST_ERR_209")
  })

  it("returns generic 500 error and logs when DB binding is missing on GET and POST", async () => {
    const { onRequestGet, onRequestPost } = await loadScoresModule()
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})

    const getRes = await onRequestGet({
      request: new Request("https://local.test/api/scores?game=ilk11&date=2026-01-01"),
      env: {},
    })
    expect(getRes.status).toBe(500)
    const getText = await getRes.text()
    expect(getText).not.toContain("D1")
    expect(getText).not.toContain("Cloudflare")
    expect(JSON.parse(getText)).toEqual({ error: "Sunucu yapılandırma hatası" })

    const postRes = await onRequestPost({
      request: new Request("https://local.test/api/scores", {
        method: "POST",
        body: JSON.stringify({ game: "ilk11" }),
      }),
      env: {},
    })
    expect(postRes.status).toBe(500)
    const postText = await postRes.text()
    expect(postText).not.toContain("D1")
    expect(postText).not.toContain("Cloudflare")
    expect(JSON.parse(postText)).toEqual({ error: "Sunucu yapılandırma hatası" })
    expect(errorSpy).toHaveBeenCalledTimes(2)
  })

  it.each(NON_OBJECT_JSON_PAYLOADS)(
    "returns HTTP 400 on POST /api/scores for non-object JSON payload %s",
    async (payload) => {
      const { onRequestPost } = await loadScoresModule()

      const res = await onRequestPost({
        request: new Request("https://local.test/api/scores", {
          method: "POST",
          body: payload,
        }),
        env: { DB: makeSuccessDb() },
      })

      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error: "Geçersiz istek içeriği" })
    }
  )

  it("preserves normal 200 behavior for valid GET and POST /api/scores requests", async () => {
    const { onRequestGet, onRequestPost } = await loadScoresModule()

    const getRes = await onRequestGet({
      request: new Request("https://local.test/api/scores?game=ilk11&date=2026-01-01"),
      env: { DB: makeSuccessDb() },
    })
    expect(getRes.status).toBe(200)
    expect(await getRes.json()).toEqual({
      game: "ilk11",
      date: "2026-01-01",
      matches: { easy: null, hard: null },
      rankings: [],
    })

    const postRes = await onRequestPost({
      request: new Request("https://local.test/api/scores", {
        method: "POST",
        body: JSON.stringify({
          game: "ilk10",
          nickname: "Berk",
          device_id: "123e4567-e89b-12d3-a456-426614174000",
          game_date: todayInIstanbul(),
          question_id: "q1",
          question_label: "En çok gol",
          found: 10,
          lives_used: 1,
          is_complete: true,
        }),
      }),
      env: { DB: makeSuccessDb() },
    })
    expect(postRes.status).toBe(200)
    expect(await postRes.json()).toEqual({ success: true })
  })
})

describe("functions/api/leaderboard.ts error redaction and JSON validation", () => {
  it("returns generic 500 error and logs when DB binding is missing on GET and POST", async () => {
    const { onRequestGet, onRequestPost } = await loadLeaderboardModule()
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})

    const getRes = await onRequestGet({
      request: new Request("https://local.test/api/leaderboard?game=kariyer&date=2026-01-01"),
      env: {},
    })
    expect(getRes.status).toBe(500)
    const getText = await getRes.text()
    expect(getText).not.toContain("D1")
    expect(JSON.parse(getText)).toEqual({ error: "Sunucu yapılandırma hatası" })

    const postRes = await onRequestPost({
      request: new Request("https://local.test/api/leaderboard", {
        method: "POST",
        body: JSON.stringify({ game: "kariyer" }),
      }),
      env: {},
    })
    expect(postRes.status).toBe(500)
    const postText = await postRes.text()
    expect(postText).not.toContain("D1")
    expect(JSON.parse(postText)).toEqual({ error: "Sunucu yapılandırma hatası" })
    expect(errorSpy).toHaveBeenCalledTimes(2)
  })

  it.each(NON_OBJECT_JSON_PAYLOADS)(
    "returns HTTP 400 on POST /api/leaderboard for non-object JSON payload %s",
    async (payload) => {
      const { onRequestPost } = await loadLeaderboardModule()

      const res = await onRequestPost({
        request: new Request("https://local.test/api/leaderboard", {
          method: "POST",
          body: payload,
        }),
        env: { DB: makeSuccessDb() },
      })

      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ error: "Geçersiz istek" })
    }
  )

  it("redacts D1 error details on GET and POST /api/leaderboard", async () => {
    const { onRequestGet, onRequestPost } = await loadLeaderboardModule()
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {})

    const getRes = await onRequestGet({
      request: new Request("https://local.test/api/leaderboard?game=kariyer&date=2026-01-01"),
      env: { DB: makeFailingDb("CANARY_LB_GET_ERR") },
    })
    expect(getRes.status).toBe(500)
    const getText = await getRes.text()
    expect(getText).not.toContain("CANARY_LB_GET_ERR")
    expect(JSON.parse(getText)).toEqual({ error: "Veritabanı hatası" })

    const postRes = await onRequestPost({
      request: new Request("https://local.test/api/leaderboard", {
        method: "POST",
        body: JSON.stringify({
          game: "kariyer",
          game_date: todayInIstanbul(),
          device_id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
          nickname: "Ali",
          score: 5,
        }),
      }),
      env: { DB: makeFailingDb("CANARY_LB_POST_ERR") },
    })
    expect(postRes.status).toBe(500)
    const postText = await postRes.text()
    expect(postText).not.toContain("CANARY_LB_POST_ERR")
    expect(JSON.parse(postText)).toEqual({ error: "Veritabanı hatası" })
    expect(errorSpy).toHaveBeenCalledWith("game_scores query:", "CANARY_LB_GET_ERR")
    expect(errorSpy).toHaveBeenCalledWith("game_scores insert:", "CANARY_LB_POST_ERR")
  })
})
