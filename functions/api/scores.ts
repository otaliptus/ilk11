interface Env {
  DB: D1Database
}

interface Ilk11ScoreRow {
  id: number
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

interface Ilk10ScoreRow {
  id: number
  nickname: string
  game_date: string
  question_id: string
  question_label: string
  found: number
  lives_used: number
  is_complete: number
  submitted_at: string
}

type GameKey = "ilk10" | "ilk11"

const MAX_REQUEST_BYTES = 8_192
const LEADERBOARD_LIMIT = 100
const DAY_MS = 86_400_000

function jsonError(message: string, status: number) {
  return Response.json({ error: message }, { status })
}

function turkeyDateKey(time: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Istanbul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(time))
}

function validateDeviceId(value: unknown): string | null {
  if (typeof value !== "string" || !/^[0-9a-f-]{36}$/i.test(value)) return null
  return value
}

function validateNickname(value: unknown): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  if (trimmed.length < 1 || trimmed.length > 20) return null
  return trimmed
}

function validateGameDate(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const now = Date.now()
  const allowedDates = [turkeyDateKey(now - DAY_MS), turkeyDateKey(now), turkeyDateKey(now + DAY_MS)]
  return allowedDates.includes(value) ? value : null
}

function validateIntInRange(value: unknown, min: number, max: number): number | null {
  if (typeof value !== "number" || !Number.isInteger(value)) return null
  if (value < min || value > max) return null
  return value
}

function validateGameKey(value: unknown): GameKey | null {
  return value === "ilk10" || value === "ilk11" ? value : null
}

function getRequestSize(request: Request): number | null {
  const raw = request.headers.get("content-length")
  if (!raw) return null
  const parsed = Number(raw)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null
}

// ---- ilk11 ----

async function handleIlk11Post(context: { env: Env }, body: Record<string, unknown>): Promise<Response> {
  const deviceId = validateDeviceId(body.device_id)
  if (!deviceId) return jsonError("Geçersiz cihaz", 400)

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

  const totalAttempts = validateIntInRange(body.total_attempts, 0, 200)
  if (totalAttempts === null) return jsonError("Toplam tahmin 0-200 olmalı", 400)

  const failed = validateIntInRange(body.failed, 0, 100)
  if (failed === null) return jsonError("Hatalı tahmin 0-100 olmalı", 400)

  const isComplete = Boolean(body.is_complete)

  const result = await context.env.DB.prepare(`
    INSERT INTO scores
      (device_id, nickname, game_date, difficulty, game_id, match_name, solved, total_attempts, failed, is_complete)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(device_id, game_date, difficulty) DO NOTHING
  `).bind(
    deviceId,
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

  if (!result.meta.changes) return jsonError("Bu gün için skor zaten gönderildi", 409)

  return Response.json({ success: true })
}

async function handleIlk11Get(context: { env: Env }, date: string): Promise<Response> {
  const getDifficultyRows = async (difficulty: "easy" | "hard") => {
    const { results } = await context.env.DB.prepare(`
    SELECT
      id,
      nickname,
      game_date,
      difficulty,
      game_id,
      match_name,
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

  const [easyRows, hardRows] = await Promise.all([
    getDifficultyRows("easy"),
    getDifficultyRows("hard"),
  ])
  const results = [...easyRows, ...hardRows]

  const matches: { easy: string | null; hard: string | null } = { easy: null, hard: null }
  for (const row of results) {
    if (row.difficulty === "easy" && !matches.easy) matches.easy = row.match_name
    if (row.difficulty === "hard" && !matches.hard) matches.hard = row.match_name
  }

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
  const deviceId = validateDeviceId(body.device_id)
  if (!deviceId) return jsonError("Geçersiz cihaz", 400)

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

  const isComplete = Boolean(body.is_complete)

  const result = await context.env.DB.prepare(`
    INSERT INTO ilk10_scores
      (device_id, nickname, game_date, question_id, question_label, found, lives_used, is_complete)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(device_id, game_date, question_id) DO NOTHING
  `).bind(
    deviceId,
    nickname,
    gameDate,
    questionIdRaw,
    questionLabelRaw,
    found,
    livesUsed,
    isComplete ? 1 : 0,
  ).run()

  if (!result.meta.changes) return jsonError("Bu gün için skor zaten gönderildi", 409)

  return Response.json({ success: true })
}

async function handleIlk10Get(context: { env: Env }, date: string): Promise<Response> {
  const { results } = await context.env.DB.prepare(`
    SELECT
      id,
      nickname,
      game_date,
      question_id,
      question_label,
      found,
      lives_used,
      is_complete,
      submitted_at
    FROM ilk10_scores
    WHERE game_date = ?
    ORDER BY is_complete DESC, found DESC, lives_used ASC, submitted_at ASC
    LIMIT ?
  `).bind(date, LEADERBOARD_LIMIT).all<Ilk10ScoreRow>()

  let questionLabel: string | null = null
  for (const row of results) {
    if (!questionLabel) questionLabel = row.question_label
  }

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
