"use client"

import { memo, useEffect, useMemo, useState } from "react"
import { Trophy } from "lucide-react"
import { type LeaderboardRow, LeaderboardTable } from "@/components/leaderboard-table"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { StatusMessage } from "@/components/ui/status-message"
import { FilterButton, FilterGroup } from "@/components/ui/filter-group"
import { formatDateForDisplay, getLastNDates, getTurkeyDateKey } from "@/lib/date"
import { type GameLeaderboardEntry, fetchGameLeaderboard } from "@/lib/games/leaderboard"
import { NEW_GAMES, formatScore } from "@/lib/games/meta"
import type { NewGameKey } from "@/lib/games/types"

type Props = {
  game: NewGameKey
  open: boolean
  onOpenChange: (open: boolean) => void
  finished: boolean
}

export const GameLeaderboard = memo(function GameLeaderboard({ game, open, onOpenChange, finished }: Props) {
  const [today, setToday] = useState(() => getTurkeyDateKey())
  const [selectedDate, setSelectedDate] = useState(today)
  const [rankings, setRankings] = useState<GameLeaderboardEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const hideScores = selectedDate === today && !finished

  const dateItems = useMemo(() => {
    if (!open) return []
    return getLastNDates(7).map((date) => ({
      date,
      ...formatDateForDisplay(date),
    }))
  }, [open])

  useEffect(() => {
    if (!open) return
    const currentToday = dateItems[0]?.date ?? getTurkeyDateKey()
    if (currentToday !== today) {
      setToday(currentToday)
      setSelectedDate((prev) => (prev === today ? currentToday : prev))
    }
  }, [open, dateItems, today])

  useEffect(() => {
    if (!open) return
    setLoading(true)
    setError(null)
    fetchGameLeaderboard(game, selectedDate)
      .then((res) => setRankings(res.rankings))
      .catch((err) => setError(err instanceof Error ? err.message : "Yükleme hatası"))
      .finally(() => setLoading(false))
  }, [game, open, selectedDate])

  const rows = useMemo<LeaderboardRow[]>(
    () =>
      rankings.map((entry, index) => ({
        key: `${entry.nickname}-${index}`,
        rank: entry.rank,
        nickname: entry.nickname,
        score: <span className="font-bold text-emerald-300">{formatScore(game, entry.score)}</span>,
      })),
    [game, rankings]
  )

  const tableCaption = useMemo(() => {
    if (!open) return ""
    const item = dateItems.find((entry) => entry.date === selectedDate) ?? formatDateForDisplay(selectedDate)
    return `${NEW_GAMES[game].title} ${item.dayNumber} ${item.monthLabel} skor tablosu`
  }, [game, open, dateItems, selectedDate])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="font-mono sm:max-w-md glass rounded-2xl flex flex-col items-center min-h-[60vh] max-h-[85vh]">
        <DialogHeader className="w-full">
          <div className="flex items-center justify-center gap-2">
            <Trophy className="h-6 w-6 text-emerald-400" />
            <DialogTitle className="text-white text-lg">{NEW_GAMES[game].title} · Skor Tablosu</DialogTitle>
          </div>
        </DialogHeader>

        <FilterGroup label="Tarih filtresi" className="grid grid-cols-7 gap-1 py-1">
          {dateItems.map(({ date, dayName, dayNumber, monthLabel }) => {
            const selected = date === selectedDate
            return (
              <FilterButton
                key={date}
                selected={selected}
                showCheck={false}
                onClick={() => setSelectedDate(date)}
                activeClassName="bg-emerald-700 text-white"
                inactiveClassName={
                  date === today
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
          {!loading && !error && rows.length > 0 && (
            <LeaderboardTable caption={tableCaption} rows={rows} hideScores={hideScores} />
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
})
