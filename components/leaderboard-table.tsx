"use client"

import type { ReactNode } from "react"
import { StatusMessage } from "@/components/ui/status-message"
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"

export type LeaderboardRow = {
  key: string
  rank: number
  nickname: string
  score: ReactNode
}

function RankCellContent({ rank, hideScores }: { rank: number; hideScores: boolean }) {
  if (hideScores) {
    return (
      <>
        <span aria-hidden="true">-</span>
        <span className="sr-only">Gizli sıra</span>
      </>
    )
  }
  if (rank === 1) {
    return (
      <>
        <span aria-hidden="true">🥇</span>
        <span className="sr-only">1. sıra</span>
      </>
    )
  }
  if (rank === 2) {
    return (
      <>
        <span aria-hidden="true">🥈</span>
        <span className="sr-only">2. sıra</span>
      </>
    )
  }
  if (rank === 3) {
    return (
      <>
        <span aria-hidden="true">🥉</span>
        <span className="sr-only">3. sıra</span>
      </>
    )
  }
  return <>{rank}</>
}

export function Ilk11ScoreCell({
  isComplete,
  solved,
  totalAttempts,
}: {
  isComplete: boolean
  solved: number
  totalAttempts: number
}) {
  if (isComplete) {
    return (
      <span className="text-emerald-300 font-bold">
        {solved}/11{" "}
        <span className="text-slate-400 font-normal text-xs">({totalAttempts})</span>
      </span>
    )
  }
  return (
    <span className="text-red-400">
      <span aria-hidden="true">❌</span>
      <span className="sr-only">Tamamlanmadı</span>
    </span>
  )
}

export function Ilk10ScoreCell({
  isComplete,
  found,
  livesUsed,
}: {
  isComplete: boolean
  found: number
  livesUsed: number
}) {
  return (
    <span className={`${isComplete ? "text-emerald-300" : "text-slate-200"} font-bold`}>
      {found}/10{" "}
      <span className="text-slate-400 font-normal text-xs">
        (
        <span aria-hidden="true">-{livesUsed}♥</span>
        <span className="sr-only">{livesUsed} can kullanıldı</span>
        )
      </span>
    </span>
  )
}

type LeaderboardTableProps = {
  caption: string
  rows: LeaderboardRow[]
  hideScores: boolean
}

export function LeaderboardResults({
  loading,
  error,
  ...table
}: LeaderboardTableProps & { loading: boolean; error: string | null }) {
  const count = table.rows.length
  const ready = !loading && !error
  return (
    <div
      className="w-full overflow-y-auto flex-1 min-h-0 mt-1 rounded-md"
      role="region"
      aria-label={table.caption}
      tabIndex={ready && count ? 0 : undefined}
    >
      {loading && (
        <div aria-hidden="true" className="space-y-2 p-2">
          {Array.from({ length: 5 }, (_, index) => (
            <div key={index} className="h-10 rounded-lg bg-slate-700/30 animate-pulse motion-reduce:animate-none" />
          ))}
        </div>
      )}
      <StatusMessage variant="alert" className="text-center py-8 text-sm text-red-400">
        {!loading ? error : null}
      </StatusMessage>
      <StatusMessage className={ready && !count ? "text-center py-8 text-sm text-slate-400" : "sr-only"}>
        {loading ? "Skorlar yükleniyor." : error ? null : count ? `${count} skor yüklendi.` : "Henüz skor yok"}
      </StatusMessage>
      {ready && count > 0 && <LeaderboardTable {...table} />}
    </div>
  )
}

export function LeaderboardTable({ caption, rows, hideScores }: LeaderboardTableProps) {
  return (
    <Table className="table-fixed border-collapse">
      <TableCaption className="sr-only">{caption}</TableCaption>
      <colgroup>
        <col className="w-10" />
        <col />
        <col className="w-28" />
      </colgroup>
      <TableHeader>
        <TableRow className="border-b border-white/10 text-[11px] font-bold text-slate-400">
          <TableHead scope="col" className="px-2 py-1.5 text-center font-bold">
            Sıra
          </TableHead>
          <TableHead scope="col" className="px-2 py-1.5 text-left font-bold">
            Oyuncu
          </TableHead>
          <TableHead scope="col" className="px-2 py-1.5 text-right font-bold">
            Skor
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row, index) => (
          <TableRow
            key={row.key}
            className={index % 2 === 0 ? "bg-slate-800/20" : undefined}
          >
            <TableCell className="px-2 py-2 text-center text-sm font-bold text-slate-400 first:rounded-l-lg">
              <RankCellContent rank={row.rank} hideScores={hideScores} />
            </TableCell>
            <TableCell className="px-2 py-2 text-sm text-white truncate font-medium">
              {row.nickname}
            </TableCell>
            <TableCell className="px-2 py-2 text-right text-sm whitespace-nowrap last:rounded-r-lg">
              {hideScores ? (
                <span className="text-muted-foreground">
                  <span aria-hidden="true">•••</span>
                  <span className="sr-only">Gizli skor</span>
                </span>
              ) : (
                row.score
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
