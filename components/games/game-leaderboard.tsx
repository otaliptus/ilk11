"use client"

import { memo, useEffect, useMemo, useState } from "react"
import { Trophy } from "lucide-react"
import { type LeaderboardRow, LeaderboardResults } from "@/components/leaderboard-table"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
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
    let cancelled = false
    setLoading(true)
    setError(null)
    fetchGameLeaderboard(game, selectedDate)
      .then((res) => {
        if (!cancelled) setRankings(res.rankings)
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Yükleme hatası")
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => { cancelled = true }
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
            <Trophy aria-hidden="true" className="h-6 w-6 text-emerald-400" />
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

        <LeaderboardResults caption={tableCaption} rows={rows} hideScores={hideScores} loading={loading} error={error} />
      </DialogContent>
    </Dialog>
  )
})
