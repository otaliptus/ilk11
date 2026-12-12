"use client"

import { useState, useEffect, useMemo } from "react"
import {
  Ilk10ScoreCell,
  Ilk11ScoreCell,
  type LeaderboardRow,
  LeaderboardTable,
} from "@/components/leaderboard-table"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { FilterButton, FilterGroup } from "@/components/ui/filter-group"
import { StatusMessage } from "@/components/ui/status-message"
import { Trophy } from "lucide-react"
import { fetchLeaderboard } from "@/lib/leaderboard"
import { markBoardFinished } from "@/lib/games/leaderboard"
import { getLastNDates, formatDateForDisplay } from "@/lib/date"
import type {
  GameKey,
  Ilk10LeaderboardEntry,
  Ilk10LeaderboardResponse,
  Ilk11LeaderboardEntry,
  Ilk11LeaderboardResponse,
  LeaderboardResponse,
} from "@/types/leaderboard"

interface LeaderboardModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The game the user is currently playing (determines default tab + spoiler-hide logic). */
  activeGame: GameKey
  /** Whether the player has completed today's instance of `activeGame`. */
  isGameComplete: boolean
  /** For ilk11 only: which difficulty the player is on. Ignored for ilk10. */
  ilk11Difficulty?: "easy" | "hard"
}

function isIlk11Response(res: LeaderboardResponse): res is Ilk11LeaderboardResponse {
  return res.game === "ilk11"
}

function isIlk10Response(res: LeaderboardResponse): res is Ilk10LeaderboardResponse {
  return res.game === "ilk10"
}

export function LeaderboardModal({
  open,
  onOpenChange,
  activeGame,
  isGameComplete,
  ilk11Difficulty,
}: LeaderboardModalProps) {
  const dates = getLastNDates(7)
  const [selectedDate, setSelectedDate] = useState(dates[0])
  const [selectedGame, setSelectedGame] = useState<GameKey>(activeGame)
  const [selectedDifficulty, setSelectedDifficulty] = useState<"easy" | "hard">(ilk11Difficulty ?? "easy")
  const [data, setData] = useState<LeaderboardResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setLoading(true)
    setError(null)
    fetchLeaderboard(selectedGame, selectedDate)
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : "Yükleme hatası"))
      .finally(() => setLoading(false))
  }, [open, selectedDate, selectedGame])

  const today = dates[0]

  useEffect(() => {
    if (isGameComplete) markBoardFinished(activeGame === "ilk11" ? `ilk11-${ilk11Difficulty ?? "easy"}` : "ilk10", today)
  }, [activeGame, ilk11Difficulty, isGameComplete, today])

  // Hide today's scores until the user finishes (only for their active game).
  const hideScores =
    selectedDate === today &&
    (selectedGame === activeGame
      ? selectedGame === "ilk11"
        ? selectedDifficulty === (ilk11Difficulty ?? "easy") && !isGameComplete
        : !isGameComplete
      : true)

  const ilk11Rankings = useMemo<Ilk11LeaderboardEntry[]>(() => {
    if (!data || !isIlk11Response(data)) return []
    const filtered = data.rankings.filter((e) => e.difficulty === selectedDifficulty)
    let rank = 1
    return filtered.map((entry, i) => {
      if (i > 0) {
        const prev = filtered[i - 1]
        const isTie =
          entry.is_complete === prev.is_complete &&
          entry.solved === prev.solved &&
          entry.total_attempts === prev.total_attempts
        if (!isTie) rank = i + 1
      }
      return { ...entry, rank }
    })
  }, [data, selectedDifficulty])

  const ilk10Rankings = useMemo<Ilk10LeaderboardEntry[]>(() => {
    if (!data || !isIlk10Response(data)) return []
    return data.rankings
  }, [data])

  const ilk11MatchName =
    data && isIlk11Response(data) ? data.matches[selectedDifficulty] ?? null : null
  const ilk10QuestionLabel = data && isIlk10Response(data) ? data.question_label : null

  const rows = useMemo<LeaderboardRow[]>(() => {
    if (selectedGame === "ilk11") {
      return ilk11Rankings.map((entry, i) => ({
        key: `${entry.nickname}-${i}`,
        rank: entry.rank,
        nickname: entry.nickname,
        score: (
          <Ilk11ScoreCell
            isComplete={entry.is_complete}
            solved={entry.solved}
            totalAttempts={entry.total_attempts}
          />
        ),
      }))
    }
    return ilk10Rankings.map((entry, i) => ({
      key: `${entry.nickname}-${i}`,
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
  }, [selectedGame, ilk11Rankings, ilk10Rankings])

  const selectedDateDisplay = formatDateForDisplay(selectedDate)
  const tableCaption =
    selectedGame === "ilk11"
      ? `İlk 11 (${selectedDifficulty === "easy" ? "Kolay" : "Zor"}) ${selectedDateDisplay.dayNumber} ${selectedDateDisplay.monthLabel} skor tablosu`
      : `İlk 10 ${selectedDateDisplay.dayNumber} ${selectedDateDisplay.monthLabel} skor tablosu`

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="font-mono sm:max-w-md glass rounded-2xl flex flex-col items-center min-h-[60vh] max-h-[85vh]">
        <DialogHeader className="w-full">
          <div className="flex items-center justify-center gap-2">
            <Trophy className="h-6 w-6 text-emerald-400" />
            <DialogTitle className="text-white text-lg">Skor Tablosu</DialogTitle>
          </div>
        </DialogHeader>

        {/* Game switcher */}
        <FilterGroup label="Oyun filtresi" className="flex gap-1">
          <FilterButton
            selected={selectedGame === "ilk11"}
            onClick={() => setSelectedGame("ilk11")}
            activeClassName="bg-sky-700 text-white"
            inactiveClassName="bg-slate-700/50 text-slate-300 hover:bg-slate-600/50"
            className="flex-1 py-1.5"
          >
            İlk 11
          </FilterButton>
          <FilterButton
            selected={selectedGame === "ilk10"}
            onClick={() => setSelectedGame("ilk10")}
            activeClassName="bg-emerald-700 text-white"
            inactiveClassName="bg-slate-700/50 text-slate-300 hover:bg-slate-600/50"
            className="flex-1 py-1.5"
          >
            İlk 10
          </FilterButton>
        </FilterGroup>

        {/* Day selector */}
        <FilterGroup label="Tarih filtresi" className="grid grid-cols-7 gap-1 py-1">
          {dates.map((date) => {
            const { dayName, dayNumber, monthLabel } = formatDateForDisplay(date)
            const isSelected = date === selectedDate
            const isToday = date === today
            return (
              <FilterButton
                key={date}
                selected={isSelected}
                showCheck={false}
                onClick={() => setSelectedDate(date)}
                activeClassName="bg-emerald-700 text-white"
                inactiveClassName={
                  isToday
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

        {/* ilk11 difficulty toggle (only when showing ilk11) */}
        {selectedGame === "ilk11" && (
          <FilterGroup label="Zorluk filtresi" className="flex gap-1">
            <FilterButton
              selected={selectedDifficulty === "easy"}
              onClick={() => setSelectedDifficulty("easy")}
              activeClassName="bg-emerald-700 text-white"
              inactiveClassName="bg-slate-700/50 text-slate-300 hover:bg-slate-600/50"
              className="flex-1 py-1.5"
            >
              Kolay
            </FilterButton>
            <FilterButton
              selected={selectedDifficulty === "hard"}
              onClick={() => setSelectedDifficulty("hard")}
              activeClassName="bg-red-700 text-white"
              inactiveClassName="bg-slate-700/50 text-slate-300 hover:bg-slate-600/50"
              className="flex-1 py-1.5"
            >
              Zor
            </FilterButton>
          </FilterGroup>
        )}

        {/* Match / question subtitle */}
        {selectedGame === "ilk11" && ilk11MatchName && (
          <div className="w-full text-xs text-slate-300 px-1">
            <span className="block break-words">{ilk11MatchName}</span>
          </div>
        )}
        {selectedGame === "ilk10" && ilk10QuestionLabel && (
          <div className="w-full text-xs text-slate-300 px-1">
            <span className="block break-words">{ilk10QuestionLabel}</span>
          </div>
        )}

        {/* Rankings */}
        <div className="w-full overflow-y-auto flex-1 min-h-0 mt-1">
          {loading && (
            <div className="space-y-2 p-2">
              {[...Array(5)].map((_, i) => (
                <div key={i} className="h-10 rounded-lg bg-slate-700/30 animate-pulse motion-reduce:animate-none" />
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
            <LeaderboardTable caption={tableCaption} rows={rows} hideScores={hideScores} />
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
