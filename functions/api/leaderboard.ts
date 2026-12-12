import { scoreLimit } from "./_lib/scoreLimit"
import { readJsonBody } from "./_lib/readJsonBody"

interface Env {
  DB: D1Database
}

const GAMES: Record<string, number> = { kesisim: 9, kariyer: 6, hangisi: 10, hoca: 6, kopru: 6, fazlalik: 5, kac: 10, hedef: 100, bulmaca: 8, kim: 8, alfabe: 10 }
const LIMIT = 100
const MAX_REQUEST_BYTES = 2_048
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

export const onRequestPost: PagesFunction<Env> = async ({ env, request }) => {
  if (!env.DB) {
    console.error("D1 binding 'DB' not configured")
    return jsonError("Sunucu yapılandırma hatası", 500)
  }

  const parsed = await readJsonBody(request, MAX_REQUEST_BYTES)
  if (!parsed.ok) {
    return parsed.reason === "too_large"
      ? jsonError("İstek çok büyük", 413)
      : jsonError("Geçersiz istek", 400)
  }
  const body = parsed.body

  const game = typeof body.game === "string" && Object.hasOwn(GAMES, body.game) ? body.game : null
  if (!game) return jsonError("Geçersiz oyun", 400)

  const now = Date.now()
  const allowedDates = [turkeyDateKey(now - DAY_MS), turkeyDateKey(now), turkeyDateKey(now + DAY_MS)]
  const gameDate = typeof body.game_date === "string" && allowedDates.includes(body.game_date) ? body.game_date : null
  if (!gameDate) return jsonError("Geçersiz oyun tarihi", 400)

  const deviceId =
    typeof body.device_id === "string" && /^[0-9a-f-]{36}$/i.test(body.device_id) ? body.device_id.toLowerCase() : null
  if (!deviceId) return jsonError("Geçersiz cihaz", 400)

  const nickname = typeof body.nickname === "string" ? body.nickname.trim() : ""
  if (nickname.length < 1 || nickname.length > 20) return jsonError("Rumuz 1-20 karakter olmalı", 400)

  const score = body.score
  if (typeof score !== "number" || !Number.isInteger(score) || score < 0 || score > GAMES[game]) {
    return jsonError("Geçersiz skor", 400)
  }

  const limited = scoreLimit(request, deviceId)
  if (limited) return limited

  try {
    const result = await env.DB.prepare(
      `INSERT INTO game_scores (game, game_date, device_id, nickname, score)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(game, game_date, device_id) DO NOTHING`
    )
      .bind(game, gameDate, deviceId, nickname, score)
      .run()
    if (!result.meta.changes) return jsonError("Bu gün için skor zaten gönderildi", 409)
  } catch (err) {
    console.error("game_scores insert:", err instanceof Error ? err.message : String(err))
    return jsonError("Veritabanı hatası", 500)
  }

  return Response.json({ success: true })
}

export const onRequestGet: PagesFunction<Env> = async ({ env, request }) => {
  if (!env.DB) {
    console.error("D1 binding 'DB' not configured")
    return jsonError("Sunucu yapılandırma hatası", 500)
  }

  const url = new URL(request.url)
  const game = url.searchParams.get("game")
  if (!game || !Object.hasOwn(GAMES, game)) return jsonError("Geçersiz oyun", 400)
  const date = url.searchParams.get("date")
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return jsonError("Geçersiz tarih", 400)

  try {
    const { results } = await env.DB.prepare(
      `SELECT nickname, score FROM game_scores
       WHERE game = ? AND game_date = ?
       ORDER BY score DESC, submitted_at ASC
       LIMIT ?`
    )
      .bind(game, date, LIMIT)
      .all<{ nickname: string; score: number }>()

    let rank = 0
    const rankings = results.map((row, index) => {
      if (index === 0 || row.score !== results[index - 1].score) rank = index + 1
      return { rank, nickname: row.nickname, score: row.score }
    })
    return Response.json({ game, date, rankings })
  } catch (err) {
    console.error("game_scores query:", err instanceof Error ? err.message : String(err))
    return jsonError("Veritabanı hatası", 500)
  }
}
