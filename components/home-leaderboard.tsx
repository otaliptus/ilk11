"use client"

import { useEffect, useMemo, useState } from "react"
import { Trophy } from "lucide-react"
import {
  Ilk10ScoreCell,
  Ilk11ScoreCell,
  type LeaderboardRow,
  LeaderboardTable,
} from "@/components/leaderboard-table"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { StatusMessage } from "@/components/ui/status-message"
import { FilterButton, FilterGroup } from "@/components/ui/filter-group"
import { formatDateForDisplay, getLastNDates } from "@/lib/date"
import { type GameLeaderboardEntry, fetchGameLeaderboard, isBoardFinished } from "@/lib/games/leaderboard"
import { NEW_GAMES, OPEN_GAME_KEYS, formatScore } from "@/lib/games/meta"
import type { NewGameKey } from "@/lib/games/types"
import { fetchLeaderboard } from "@/lib/leaderboard"
import type { Ilk10LeaderboardResponse, Ilk11LeaderboardEntry, Ilk11LeaderboardResponse } from "@/types/leaderboard"

// The home page leaderboard: every game. Today's scores stay hidden until this device has finished that game.
type Game = "ilk11" | "ilk10" | NewGameKey

const GAMES: { key: Game; title: string; selected: string }[] = [
  { key: "ilk11", title: "İlk 11", selected: "bg-sky-700 border-sky-400/50" },
  { key: "ilk10", title: "İlk 10", selected: "bg-emerald-700 border-emerald-400/50" },
  ...OPEN_GAME_KEYS.map((key) => ({ key, title: NEW_GAMES[key].title, selected: NEW_GAMES[key].tile })),
]

function ilk11Rows(data: Ilk11LeaderboardResponse, difficulty: "easy" | "hard"): LeaderboardRow[] {
  const filtered = data.rankings.filter((entry) => entry.difficulty === difficulty)
  let rank = 1
  return filtered.map((entry: Ilk11LeaderboardEntry, index) => {
    const prev = filtered[index - 1]
    if (prev && !(entry.is_complete === prev.is_complete && entry.solved === prev.solved && entry.total_attempts === prev.total_attempts)) {
      rank = index + 1
    }
    return {
      key: `${entry.nickname}-${index}`,
      rank,
      nickname: entry.nickname,
      score: (
        <Ilk11ScoreCell
          isComplete={entry.is_complete}
          solved={entry.solved}
          totalAttempts={entry.total_attempts}
        />
      ),
    }
  })
}

function ilk10Rows(data: Ilk10LeaderboardResponse): LeaderboardRow[] {
  return data.rankings.map((entry, index) => ({
    key: `${entry.nickname}-${index}`,
    rank: entry.rank,
    nickname: entry.nickname,
    score: (
      <Ilk10ScoreCell
        isComplete={entry.is_complete}
        found={entry.found}
        livesUsed={entry.lives_used}
      />
    ),
  }))
}

function gameRows(game: NewGameKey, rankings: GameLeaderboardEntry[]): LeaderboardRow[] {
  return rankings.map((entry, index) => ({
    key: `${entry.nickname}-${index}`,
    rank: entry.rank,
    nickname: entry.nickname,
    score: <span className="text-emerald-300 font-bold">{formatScore(game, entry.score)}</span>,
  }))
}

type Loaded =
  | { game: "ilk11"; data: Ilk11LeaderboardResponse }
  | { game: "ilk10"; data: Ilk10LeaderboardResponse }
  | { game: NewGameKey; rankings: GameLeaderboardEntry[] }

export function HomeLeaderboard({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const dates = getLastNDates(7)
  const today = dates[0]
  const [game, setGame] = useState<Game>("ilk11")
  const [date, setDate] = useState(today)
  const [difficulty, setDifficulty] = useState<"easy" | "hard">("easy")
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const hide = date === today && !isBoardFinished(game === "ilk11" ? `ilk11-${difficulty}` : game, today)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setLoading(true)
    setError(null)
    const request: Promise<Loaded> =
      game === "ilk11" || game === "ilk10"
        ? fetchLeaderboard(game, date).then((data) => ({ game, data }) as Loaded)
        : fetchGameLeaderboard(game, date).then((res) => ({ game, rankings: res.rankings }))
    request
      .then((result) => {
        if (!cancelled) setLoaded(result)
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Yükleme hatası")
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, game, date])

  const rows = useMemo<LeaderboardRow[]>(() => {
    if (!loaded || loaded.game !== game) return []
    if (loaded.game === "ilk11") return "data" in loaded && loaded.data.game === "ilk11" ? ilk11Rows(loaded.data, difficulty) : []
    if (loaded.game === "ilk10") return "data" in loaded && loaded.data.game === "ilk10" ? ilk10Rows(loaded.data) : []
    return "rankings" in loaded ? gameRows(loaded.game, loaded.rankings) : []
  }, [loaded, game, difficulty])

  const gameTitle = GAMES.find((entry) => entry.key === game)?.title ?? game
  const selectedDateDisplay = formatDateForDisplay(date)
  const tableCaption =
    game === "ilk11"
      ? `${gameTitle} (${difficulty === "easy" ? "Kolay" : "Zor"}) ${selectedDateDisplay.dayNumber} ${selectedDateDisplay.monthLabel} skor tablosu`
      : `${gameTitle} ${selectedDateDisplay.dayNumber} ${selectedDateDisplay.monthLabel} skor tablosu`

  let subtitle: string | null = null
  if (loaded && "data" in loaded && loaded.game === game) {
    if (loaded.data.game === "ilk11") subtitle = loaded.data.matches[difficulty] ?? null
    else if (loaded.data.game === "ilk10") subtitle = loaded.data.question_label
  }

  const chip = "py-1.5 px-1"

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="font-mono sm:max-w-md glass rounded-2xl flex flex-col items-center min-h-[60vh] max-h-[85vh]">
        <DialogHeader className="w-full">
          <div className="flex items-center justify-center gap-2">
            <Trophy className="h-6 w-6 text-emerald-400" />
            <DialogTitle className="text-white text-lg">Skor Tablosu</DialogTitle>
          </div>
        </DialogHeader>

        <FilterGroup label="Oyun filtresi" className="grid grid-cols-4 gap-1">
          {GAMES.map((entry) => (
            <FilterButton
              key={entry.key}
              selected={game === entry.key}
              onClick={() => setGame(entry.key)}
              activeClassName={entry.selected}
              inactiveClassName="bg-slate-700/50 text-slate-300 hover:bg-slate-600/50"
              className={chip}
            >
              <span className="truncate">{entry.title}</span>
            </FilterButton>
          ))}
        </FilterGroup>

        <FilterGroup label="Tarih filtresi" className="grid grid-cols-7 gap-1 py-1">
          {dates.map((day) => {
            const { dayName, dayNumber, monthLabel } = formatDateForDisplay(day)
            return (
              <FilterButton
                key={day}
                selected={day === date}
                showCheck={false}
                onClick={() => setDate(day)}
                activeClassName="bg-emerald-700 text-white"
                inactiveClassName={
                  day === today
                    ? "bg-emerald-600/20 text-emerald-300 hover:bg-emerald-600/30"
                    : "bg-slate-700/50 text-slate-300 hover:bg-slate-600/50"
                }
                className="flex-col gap-0 py-1.5 pb-2"
              >
                <span className="text-[10px] leading-none">{dayName}</span>
                <span className="text-sm leading-tight">{dayNumber}</span>
                <span className="text-[9px] leading-none uppercase">{monthLabel}</span>
              </FilterButton>
            )
          })}
        </FilterGroup>

        {game === "ilk11" && (
          <FilterGroup label="Zorluk filtresi" className="flex gap-1">
            {(["easy", "hard"] as const).map((level) => (
              <FilterButton
                key={level}
                selected={difficulty === level}
                onClick={() => setDifficulty(level)}
                activeClassName={level === "easy" ? "bg-emerald-700 text-white" : "bg-red-700 text-white"}
                inactiveClassName="bg-slate-700/50 text-slate-300 hover:bg-slate-600/50"
                className="flex-1 py-1.5"
              >
                {level === "easy" ? "Kolay" : "Zor"}
              </FilterButton>
            ))}
          </FilterGroup>
        )}

        {subtitle && (
          <div className="w-full text-xs text-slate-300 px-1">
            <span className="block break-words">{subtitle}</span>
          </div>
        )}

        <div className="w-full overflow-y-auto flex-1 min-h-0 mt-1">
          {loading && (
            <div className="space-y-2 p-2">
              {[...Array(5)].map((_, index) => (
                <div key={index} className="h-10 rounded-lg bg-slate-700/30 animate-pulse motion-reduce:animate-none" />
              ))}
            </div>
          )}
          <StatusMessage variant="alert" className="text-center py-8 text-sm text-red-400">
            {!loading ? error : null}
          </StatusMessage>
          <StatusMessage variant="status" className="text-center py-8 text-sm text-slate-400">
            {!loading && !error && rows.length === 0 ? "Henüz skor yok" : null}
          </StatusMessage>
          {!loading && !error && rows.length > 0 && (
            <LeaderboardTable caption={tableCaption} rows={rows} hideScores={hide} />
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
