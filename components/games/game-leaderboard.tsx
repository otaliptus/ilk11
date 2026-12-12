"use client"

import { useEffect, useState } from "react"
import { Trophy } from "lucide-react"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { StatusMessage } from "@/components/ui/status-message"
import { formatDateForDisplay, getLastNDates } from "@/lib/date"
import { type GameLeaderboardEntry, fetchGameLeaderboard } from "@/lib/games/leaderboard"
import { NEW_GAMES, formatScore } from "@/lib/games/meta"
import type { NewGameKey } from "@/lib/games/types"

type Props = {
  game: NewGameKey
  open: boolean
  onOpenChange: (open: boolean) => void
  finished: boolean
}

export function GameLeaderboard({ game, open, onOpenChange, finished }: Props) {
  const dates = getLastNDates(7)
  const today = dates[0]
  const [selectedDate, setSelectedDate] = useState(today)
  const [rankings, setRankings] = useState<GameLeaderboardEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const hideScores = selectedDate === today && !finished

  useEffect(() => {
    if (!open) return
    setLoading(true)
    setError(null)
    fetchGameLeaderboard(game, selectedDate)
      .then((res) => setRankings(res.rankings))
      .catch((err) => setError(err instanceof Error ? err.message : "Yükleme hatası"))
      .finally(() => setLoading(false))
  }, [game, open, selectedDate])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="font-mono sm:max-w-md glass rounded-2xl flex flex-col items-center min-h-[60vh] max-h-[85vh]">
        <DialogHeader className="w-full">
          <div className="flex items-center justify-center gap-2">
            <Trophy className="h-6 w-6 text-emerald-400" />
            <DialogTitle className="text-white text-lg">{NEW_GAMES[game].title} · Skor Tablosu</DialogTitle>
          </div>
        </DialogHeader>

        <div className="grid grid-cols-7 gap-1 w-full py-1">
          {dates.map((date) => {
            const { dayName, dayNumber, monthLabel } = formatDateForDisplay(date)
            const selected = date === selectedDate
            return (
              <button
                key={date}
                onClick={() => setSelectedDate(date)}
                className={`flex flex-col items-center py-1.5 rounded-lg text-xs font-bold transition-colors ${
                  selected
                    ? "bg-emerald-600 text-white"
                    : date === today
                      ? "bg-emerald-600/20 text-emerald-300 hover:bg-emerald-600/30"
                      : "bg-slate-700/50 text-slate-300 hover:bg-slate-600/50"
                }`}
              >
                <span className="text-[10px] leading-none">{dayName}</span>
                <span className="text-sm leading-tight">{dayNumber}</span>
                <span className="text-[9px] leading-none uppercase">{monthLabel}</span>
              </button>
            )
          })}
        </div>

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
            {!loading && !error && rankings.length === 0 ? "Henüz skor yok" : null}
          </StatusMessage>
          {!loading &&
            !error &&
            rankings.map((entry, index) => (
              <div
                key={`${entry.nickname}-${index}`}
                className={`flex items-center gap-2 px-2 py-2 ${index % 2 === 0 ? "bg-slate-800/20" : ""} rounded-lg`}
              >
                <span className="w-8 text-center text-sm font-bold text-slate-400 flex-shrink-0">
                  {hideScores ? "-" : entry.rank === 1 ? "🥇" : entry.rank === 2 ? "🥈" : entry.rank === 3 ? "🥉" : entry.rank}
                </span>
                <span className="flex-1 text-sm text-white truncate font-medium">{entry.nickname}</span>
                <span className="w-20 text-right text-sm font-bold text-emerald-300 flex-shrink-0">
                  {hideScores ? <span className="text-slate-500">•••</span> : formatScore(game, entry.score)}
                </span>
              </div>
            ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}
