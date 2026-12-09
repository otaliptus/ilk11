import { isNewGameKey } from "@/lib/games/meta"
import type { NewGameKey } from "@/lib/games/types"

export type GameLeaderboardEntry = { rank: number; nickname: string; score: number }

export type GameLeaderboardResponse = { game: NewGameKey; date: string; rankings: GameLeaderboardEntry[] }

const submittedKey = (game: NewGameKey, dateKey: string) => `games_submitted_${game}_${dateKey}`

export function isGameScoreSubmitted(game: NewGameKey, dateKey: string): boolean {
  try {
    return localStorage.getItem(submittedKey(game, dateKey)) === "1"
  } catch {
    return false
  }
}

export function markGameScoreSubmitted(game: NewGameKey, dateKey: string): void {
  try {
    localStorage.setItem(submittedKey(game, dateKey), "1")
  } catch {
    // ignore storage errors
  }
}

// Today's scores on the home page unlock per board once this device has finished it.
export type Board = NewGameKey | "ilk10" | "ilk11-easy" | "ilk11-hard"

const finishedKey = (board: Board, dateKey: string) => `leaderboard_finished_${board}_${dateKey}`

export function isBoardFinished(board: Board, dateKey: string): boolean {
  try {
    if (localStorage.getItem(finishedKey(board, dateKey)) === "1") return true
    return isNewGameKey(board) && isGameScoreSubmitted(board, dateKey)
  } catch {
    return false
  }
}

export function markBoardFinished(board: Board, dateKey: string): void {
  try {
    localStorage.setItem(finishedKey(board, dateKey), "1")
  } catch {
    // ignore storage errors
  }
}

export async function submitGameScore(input: {
  game: NewGameKey
  game_date: string
  device_id: string
  nickname: string
  score: number
}): Promise<void> {
  const res = await fetch("/api/leaderboard", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  })
  if (res.status === 409) return
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string }
    throw new Error(body.error ?? `Gönderme başarısız (${res.status})`)
  }
}

export async function fetchGameLeaderboard(game: NewGameKey, date: string): Promise<GameLeaderboardResponse> {
  const res = await fetch(`/api/leaderboard?game=${encodeURIComponent(game)}&date=${encodeURIComponent(date)}`)
  if (!res.ok) throw new Error(`Skor tablosu yüklenemedi (${res.status})`)
  return res.json()
}
