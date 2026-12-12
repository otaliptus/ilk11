import { scoreLimit } from "./_lib/scoreLimit"
import { readJsonBody } from "./_lib/readJsonBody"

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
  return value.toLowerCase()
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

// Pages deploys independently of D1. Only fall back for the pre-0005 schema,
// and never replace another submission with the same nickname.
async function insertScore(
  db: D1Database,
  deviceId: string,
  sql: string,
  legacySql: string,
  values: (string | number)[],
): Promise<Response> {
  try {
    const result = await db.prepare(sql).bind(deviceId, ...values).run()
    if (!result.meta.changes) return jsonError("Bu gün için skor zaten gönderildi", 409)
  } catch (error) {
    if (!(error instanceof Error) || !/table (?:ilk10_)?scores has no column named device_id/i.test(error.message)) {
      throw error
    }
    const result = await db.prepare(legacySql).bind(...values).run()
    if (!result.meta.changes) return jsonError("Bu rumuz kullanılmış, başka bir rumuz seçin", 400)
  }
  return Response.json({ success: true })
}

// ---- ilk11 ----

async function handleIlk11Post(context: { env: Env; request: Request }, body: Record<string, unknown>): Promise<Response> {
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

  const limited = scoreLimit(context.request, deviceId)
  if (limited) return limited

  return insertScore(
    context.env.DB,
    deviceId,
    `INSERT INTO scores
      (device_id, nickname, game_date, difficulty, game_id, match_name, solved, total_attempts, failed, is_complete)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(device_id, game_date, difficulty) DO NOTHING`,
    `INSERT INTO scores
      (nickname, game_date, difficulty, game_id, match_name, solved, total_attempts, failed, is_complete)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(nickname, game_date, difficulty) DO NOTHING`,
    [nickname, gameDate, difficulty, gameId, matchNameRaw, solved, totalAttempts, failed, isComplete ? 1 : 0],
  )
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

async function handleIlk10Post(context: { env: Env; request: Request }, body: Record<string, unknown>): Promise<Response> {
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

  const isComplete = validateBoolean(body.is_complete)
  if (isComplete === null) return jsonError("Tamamlanma durumu geçersiz", 400)

  if (isComplete !== (found === 10)) {
    return jsonError("Tamamlanma durumu skorla tutarsız", 400)
  }

  if (found !== 10 && livesUsed !== 5) {
    return jsonError("Oyun bitmeden skor gönderilemez", 400)
  }

  const limited = scoreLimit(context.request, deviceId)
  if (limited) return limited

  // A device gets one entry per day, even if a published question changes.
  // Check in the INSERT itself so concurrent submissions cannot race. The
  // existing (device_id, game_date, question_id) index covers this lookup.
  const daily = await fetchStaticJson(context, `/data/ilk10/daily/${gameDate}.json`)
  const question = daily?.dateKey === gameDate ? daily.question as Record<string, unknown> | undefined : undefined
  const canonicalId = normalizeNonEmptyString(question?.id)
  const canonicalLabel = normalizeNonEmptyString(question?.shortLabel)
  if (canonicalId && canonicalId !== questionIdRaw) return jsonError("Günün sorusu değişti, sayfayı yenile", 400)

  return insertScore(
    context.env.DB,
    deviceId,
    `INSERT INTO ilk10_scores
      (device_id, nickname, game_date, question_id, question_label, found, lives_used, is_complete)
    SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8
    WHERE NOT EXISTS (SELECT 1 FROM ilk10_scores WHERE device_id = ?1 AND game_date = ?3)
    ON CONFLICT(device_id, game_date, question_id) DO NOTHING`,
    `INSERT INTO ilk10_scores
      (nickname, game_date, question_id, question_label, found, lives_used, is_complete)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(nickname, game_date, question_id) DO NOTHING`,
    [nickname, gameDate, canonicalId ?? questionIdRaw, canonicalLabel ?? questionLabelRaw, found, livesUsed, isComplete ? 1 : 0],
  )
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
    console.error("D1 binding 'DB' not configured")
    return jsonError("Sunucu yapılandırma hatası", 500)
  }

  const parsed = await readJsonBody(context.request, MAX_REQUEST_BYTES)
  if (!parsed.ok) {
    return parsed.reason === "too_large"
      ? jsonError("İstek çok büyük", 413)
      : jsonError("Geçersiz istek içeriği", 400)
  }
  const body = parsed.body

  const game = validateGameKey(body.game)
  if (!game) return jsonError("Oyun 'ilk10' veya 'ilk11' olmalı", 400)

  try {
    return game === "ilk11"
      ? await handleIlk11Post(context, body)
      : await handleIlk10Post(context, body)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error("D1 insert error:", msg)
    return jsonError("Veritabanı hatası", 500)
  }
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  if (!context.env.DB) {
    console.error("D1 binding 'DB' not configured")
    return jsonError("Sunucu yapılandırma hatası", 500)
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
    return jsonError("Veritabanı hatası", 500)
  }
}
