interface Env {
  DB: D1Database
  ASSETS?: Fetcher
}

interface Ilk11ScoreRow {
  id: number
  nickname: string
  game_date: string
  difficulty: "easy" | "hard"
  game_id: number
  solved: number
  total_attempts: number
  failed: number
  is_complete: number
  submitted_at: string
}

interface Ilk10ScoreRow {
  id: number
  nickname: string
  game_date: string
  question_id: string
  found: number
  lives_used: number
  is_complete: number
  submitted_at: string
}

type GameKey = "ilk10" | "ilk11"

const MAX_REQUEST_BYTES = 8_192
const LEADERBOARD_LIMIT = 100

function jsonError(message: string, status: number) {
  return Response.json({ error: message }, { status })
}

function validateNickname(value: unknown): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (trimmed.length < 1 || trimmed.length > 20) return null
  return trimmed
}

function validateGameDate(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  return value
}

function validateIntInRange(value: unknown, min: number, max: number): number | null {
  if (typeof value !== "number" || !Number.isInteger(value)) return null
  if (value < min || value > max) return null
  return value
}

function validateGameKey(value: unknown): GameKey | null {
  return value === "ilk10" || value === "ilk11" ? value : null
}

function validateBoolean(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null
}

function normalizeNonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

async function fetchStaticJson(
  context: { env: Env; request: Request },
  assetPath: string,
): Promise<Record<string, unknown> | null> {
  if (!context.env.ASSETS) return null
  try {
    const assetUrl = new URL(assetPath, context.request.url)
    const res = await context.env.ASSETS.fetch(new Request(assetUrl.toString(), { method: "GET" }))
    if (!res.ok) return null
    const parsed = (await res.json()) as unknown
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null
  } catch {
    return null
  }
}

async function resolveCanonicalIlk11Matches(
  context: { env: Env; request: Request },
  date: string,
): Promise<{ easy: string | null; hard: string | null }> {
  const payload = await fetchStaticJson(context, `/data/daily/${date}.json`)
  if (!payload || payload.dateKey !== date) {
    return { easy: null, hard: null }
  }
  const ilk11 = payload.ilk11
  if (!ilk11 || typeof ilk11 !== "object") {
    return { easy: null, hard: null }
  }
  const easyGame = (ilk11 as Record<string, unknown>).easy
  const hardGame = (ilk11 as Record<string, unknown>).hard
  return {
    easy: easyGame && typeof easyGame === "object"
      ? normalizeNonEmptyString((easyGame as Record<string, unknown>).game)
      : null,
    hard: hardGame && typeof hardGame === "object"
      ? normalizeNonEmptyString((hardGame as Record<string, unknown>).game)
      : null,
  }
}

async function resolveCanonicalIlk10Label(
  context: { env: Env; request: Request },
  date: string,
): Promise<string | null> {
  const payload = await fetchStaticJson(context, `/data/ilk10/daily/${date}.json`)
  if (!payload || payload.dateKey !== date) return null
  const question = payload.question
  if (!question || typeof question !== "object") return null
  return normalizeNonEmptyString((question as Record<string, unknown>).shortLabel)
}

function getRequestSize(request: Request): number | null {
  const raw = request.headers.get("content-length")
  if (!raw) return null
  const parsed = Number(raw)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null
}

// ---- ilk11 ----

async function handleIlk11Post(context: { env: Env }, body: Record<string, unknown>): Promise<Response> {
  const nickname = validateNickname(body.nickname)
  if (!nickname) return jsonError("Rumuz 1-20 karakter olmalı", 400)

  const gameDate = validateGameDate(body.game_date)
  if (!gameDate) return jsonError("Geçersiz oyun tarihi", 400)

  const difficulty = body.difficulty === "easy" || body.difficulty === "hard" ? body.difficulty : null
  if (!difficulty) return jsonError("Zorluk 'easy' veya 'hard' olmalı", 400)

  const gameId = validateIntInRange(body.game_id, 0, Number.MAX_SAFE_INTEGER)
  if (gameId === null) return jsonError("Geçersiz oyun numarası", 400)

  const matchNameRaw = typeof body.match_name === "string" ? body.match_name.trim() : ""
  if (matchNameRaw.length < 1 || matchNameRaw.length > 120) {
    return jsonError("Maç adı 1-120 karakter olmalı", 400)
  }

  const solved = validateIntInRange(body.solved, 0, 11)
  if (solved === null) return jsonError("Çözüm sayısı 0-11 olmalı", 400)

  const totalAttempts = validateIntInRange(body.total_attempts, 0, 88)
  if (totalAttempts === null) return jsonError("Toplam tahmin 0-88 olmalı", 400)

  const failed = validateIntInRange(body.failed, 0, 11)
  if (failed === null) return jsonError("Hatalı tahmin 0-11 olmalı", 400)

  const isComplete = validateBoolean(body.is_complete)
  if (isComplete === null) return jsonError("Tamamlanma durumu geçersiz", 400)

  if (solved + failed > 11) {
    return jsonError("Çözüm ve hatalı toplamı 11'i aşamaz", 400)
  }

  if (totalAttempts < solved + failed * 8 || totalAttempts > 88) {
    return jsonError("Toplam tahmin sayısı skorla tutarsız", 400)
  }

  if (isComplete !== ((solved + failed) === 11)) {
    return jsonError("Tamamlanma durumu skorla tutarsız", 400)
  }

  await context.env.DB.prepare(`
    INSERT OR REPLACE INTO scores
      (nickname, game_date, difficulty, game_id, match_name, solved, total_attempts, failed, is_complete)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    nickname,
    gameDate,
    difficulty,
    gameId,
    matchNameRaw,
    solved,
    totalAttempts,
    failed,
    isComplete ? 1 : 0,
  ).run()

  return Response.json({ success: true })
}

async function handleIlk11Get(context: { env: Env; request: Request }, date: string): Promise<Response> {
  const getDifficultyRows = async (difficulty: "easy" | "hard") => {
    const { results } = await context.env.DB.prepare(`
    SELECT
      id,
      nickname,
      game_date,
      difficulty,
      game_id,
      solved,
      total_attempts,
      failed,
      is_complete,
      submitted_at
    FROM scores
    WHERE game_date = ? AND difficulty = ?
    ORDER BY is_complete DESC, solved DESC, total_attempts ASC, submitted_at ASC
    LIMIT ?
  `).bind(date, difficulty, LEADERBOARD_LIMIT).all<Ilk11ScoreRow>()
    return results
  }

  const [easyRows, hardRows, matches] = await Promise.all([
    getDifficultyRows("easy"),
    getDifficultyRows("hard"),
    resolveCanonicalIlk11Matches(context, date),
  ])
  const results = [...easyRows, ...hardRows]

  const rankings: Array<{
    game: "ilk11"
    rank: number
    nickname: string
    difficulty: "easy" | "hard"
    solved: number
    total_attempts: number
    failed: number
    is_complete: boolean
  }> = []
  let currentRank = 1
  for (let i = 0; i < results.length; i++) {
    const row = results[i]
    if (i > 0) {
      const prev = results[i - 1]
      const isTie =
        row.is_complete === prev.is_complete &&
        row.solved === prev.solved &&
        row.total_attempts === prev.total_attempts
      if (!isTie) currentRank = i + 1
    }
    rankings.push({
      game: "ilk11",
      rank: currentRank,
      nickname: row.nickname,
      difficulty: row.difficulty,
      solved: row.solved,
      total_attempts: row.total_attempts,
      failed: row.failed,
      is_complete: Boolean(row.is_complete),
    })
  }

  return Response.json({ game: "ilk11", date, matches, rankings })
}

// ---- ilk10 ----

async function handleIlk10Post(context: { env: Env }, body: Record<string, unknown>): Promise<Response> {
  const nickname = validateNickname(body.nickname)
  if (!nickname) return jsonError("Rumuz 1-20 karakter olmalı", 400)

  const gameDate = validateGameDate(body.game_date)
  if (!gameDate) return jsonError("Geçersiz oyun tarihi", 400)

  const questionIdRaw = typeof body.question_id === "string" ? body.question_id.trim() : ""
  if (questionIdRaw.length < 1 || questionIdRaw.length > 120) {
    return jsonError("Soru ID 1-120 karakter olmalı", 400)
  }

  const questionLabelRaw = typeof body.question_label === "string" ? body.question_label.trim() : ""
  if (questionLabelRaw.length < 1 || questionLabelRaw.length > 120) {
    return jsonError("Soru başlığı 1-120 karakter olmalı", 400)
  }

  const found = validateIntInRange(body.found, 0, 10)
  if (found === null) return jsonError("Bulunan sayısı 0-10 olmalı", 400)

  const livesUsed = validateIntInRange(body.lives_used, 0, 5)
  if (livesUsed === null) return jsonError("Kullanılan can 0-5 olmalı", 400)

  const isComplete = validateBoolean(body.is_complete)
  if (isComplete === null) return jsonError("Tamamlanma durumu geçersiz", 400)

  if (isComplete !== (found === 10)) {
    return jsonError("Tamamlanma durumu skorla tutarsız", 400)
  }

  if (found !== 10 && livesUsed !== 5) {
    return jsonError("Oyun bitmeden skor gönderilemez", 400)
  }

  await context.env.DB.prepare(`
    INSERT OR REPLACE INTO ilk10_scores
      (nickname, game_date, question_id, question_label, found, lives_used, is_complete)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(
    nickname,
    gameDate,
    questionIdRaw,
    questionLabelRaw,
    found,
    livesUsed,
    isComplete ? 1 : 0,
  ).run()

  return Response.json({ success: true })
}

async function handleIlk10Get(context: { env: Env; request: Request }, date: string): Promise<Response> {
  const [{ results }, questionLabel] = await Promise.all([
    context.env.DB.prepare(`
      SELECT
        id,
        nickname,
        game_date,
        question_id,
        found,
        lives_used,
        is_complete,
        submitted_at
      FROM ilk10_scores
      WHERE game_date = ?
      ORDER BY is_complete DESC, found DESC, lives_used ASC, submitted_at ASC
      LIMIT ?
    `).bind(date, LEADERBOARD_LIMIT).all<Ilk10ScoreRow>(),
    resolveCanonicalIlk10Label(context, date),
  ])

  const rankings: Array<{
    game: "ilk10"
    rank: number
    nickname: string
    found: number
    lives_used: number
    is_complete: boolean
  }> = []
  let currentRank = 1
  for (let i = 0; i < results.length; i++) {
    const row = results[i]
    if (i > 0) {
      const prev = results[i - 1]
      const isTie =
        row.is_complete === prev.is_complete &&
        row.found === prev.found &&
        row.lives_used === prev.lives_used
      if (!isTie) currentRank = i + 1
    }
    rankings.push({
      game: "ilk10",
      rank: currentRank,
      nickname: row.nickname,
      found: row.found,
      lives_used: row.lives_used,
      is_complete: Boolean(row.is_complete),
    })
  }

  return Response.json({ game: "ilk10", date, question_label: questionLabel, rankings })
}

// ---- entry points ----

export const onRequestPost: PagesFunction<Env> = async (context) => {
  if (!context.env.DB) {
    return jsonError("D1 binding 'DB' not configured. Bind it in Cloudflare Pages → Settings → Functions → D1.", 500)
  }

  const requestSize = getRequestSize(context.request)
  if (requestSize !== null && requestSize > MAX_REQUEST_BYTES) {
    return jsonError("İstek çok büyük", 413)
  }

  let body: Record<string, unknown>
  try {
    body = (await context.request.json()) as Record<string, unknown>
  } catch {
    return jsonError("Geçersiz istek içeriği", 400)
  }

  const game = validateGameKey(body.game)
  if (!game) return jsonError("Oyun 'ilk10' veya 'ilk11' olmalı", 400)

  try {
    return game === "ilk11"
      ? await handleIlk11Post(context, body)
      : await handleIlk10Post(context, body)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error("D1 insert error:", msg)
    return jsonError(`Veritabanı hatası: ${msg}`, 500)
  }
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  if (!context.env.DB) {
    return jsonError("D1 binding 'DB' not configured. Bind it in Cloudflare Pages → Settings → Functions → D1.", 500)
  }

  const url = new URL(context.request.url)
  const date = url.searchParams.get("date")
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return jsonError("date parametresi gerekli (YYYY-AA-GG)", 400)
  }

  const gameParam = url.searchParams.get("game")
  const game = validateGameKey(gameParam)
  if (!game) return jsonError("Oyun 'ilk10' veya 'ilk11' olmalı", 400)

  try {
    return game === "ilk11"
      ? await handleIlk11Get(context, date)
      : await handleIlk10Get(context, date)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error("D1 query error:", msg)
    return jsonError(`Veritabanı hatası: ${msg}`, 500)
  }
}
