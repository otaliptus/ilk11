"use client"

import { type ReactNode, useEffect, useState } from "react"
import { Flag } from "@/components/games/flag"
import { GameShell } from "@/components/games/game-shell"
import { Button } from "@/components/ui/button"
import { StatusIndicator, type StatusKind } from "@/components/ui/status-indicator"
import { StatusMessage } from "@/components/ui/status-message"
import { useAnnounce } from "@/components/live-announcer"
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { PlayerSearch } from "@/components/games/player-search"
import { ResultPanel } from "@/components/games/result-panel"
import { type PlayerOption, useDailyPuzzle, useStoredState } from "@/lib/games/client"
import {
  KIM_GROUPS,
  KIM_GUESSES,
  type KimArrow,
  type KimMarks,
  type KimPlayers,
  type KimRow,
  type KimState,
  kimFinished,
  kimGiveUp,
  kimGuess,
  kimInitialState,
  kimLine,
  kimMarks,
  kimPuzzleId,
  kimRow,
  kimScore,
  kimSeasonLabel,
  kimShareText,
  kimSolved,
} from "@/lib/games/kim"
import { NEW_GAMES, SHARE_ORIGIN } from "@/lib/games/meta"

const BUILD_ID = process.env.NEXT_PUBLIC_BUILD_ID ?? "dev"

const RULES = [
  `Gizli Süper Lig oyuncusunu bul. ${KIM_GUESSES} hakkın var.`,
  "Her tahminde oyuncunun uyruğu, mevkisi (kaleci, defans, orta saha, forvet), gizli oyuncuyla ortak kulüpleri, ilk ve son Süper Lig sezonu, Süper Lig'de oynadığı takım sayısı, golü ve maçı gösterilir.",
  "Yeşil aynı demek. ↑ gizli oyuncununki daha yüksek ya da daha geç, ↓ daha düşük ya da daha erken.",
  "2000/01 sonrası Süper Lig'de oynamış oyuncular geçer, kariyerlerinin tamamı sayılır. Son sezon, takım sayısı, gol ve maçlar 2025/26 sonuna kadardır, veriler 1985/86'dan başlar.",
  "Gizli oyuncunun ilk Süper Lig sezonu 2001/02 ya da sonrası.",
]

const ARROWS: Record<KimArrow, string> = { up: "↑", down: "↓", equal: "" }

const ARROW_LABELS: Record<KimArrow, string> = {
  up: "daha yüksek",
  down: "daha düşük",
  equal: "doğru",
}

const TONE_LABELS: Record<"hit" | "near" | "miss", string> = {
  hit: "doğru",
  near: "kısmi eşleşme",
  miss: "yanlış",
}

function usePlayers() {
  const [players, setPlayers] = useState<KimPlayers | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    fetch(`/data/games/kim-players.json?v=${encodeURIComponent(BUILD_ID)}`)
      .then((res) => {
        if (!res.ok) throw new Error(`Oyun yüklenemedi (${res.status})`)
        return res.json() as Promise<KimPlayers>
      })
      .then((data) => {
        if (!cancelled) setPlayers(data)
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Oyun yüklenemedi")
      })
    return () => {
      cancelled = true
    }
  }, [])

  return { players, error }
}

const CELL_STATUS: Record<"hit" | "near" | "miss", StatusKind> = {
  hit: "correct",
  near: "near",
  miss: "absent",
}

function Cell({
  tone,
  title,
  srStatus,
  children,
}: {
  tone: "hit" | "near" | "miss"
  title?: string
  srStatus?: string
  children: ReactNode
}) {
  const colors = {
    hit: "bg-emerald-600/70 border border-solid border-emerald-300/80",
    near: "bg-amber-500/60 border border-dashed border-amber-200/90",
    miss: "bg-slate-700/60 border border-solid border-slate-500/70",
  }
  const status = CELL_STATUS[tone]
  return (
    <div
      title={title}
      className={`relative flex min-h-[2.75rem] min-w-0 items-center justify-center overflow-hidden rounded-lg px-1 pt-2.5 pb-1 text-xs font-bold leading-tight ${colors[tone]}`}
    >
      {children}
      <StatusIndicator status={status} label={srStatus} variant="corner" size="xxs" />
    </div>
  )
}

function GuessRow({ name, row, mark }: { name: string; row: KimRow; mark: KimMarks }) {
  const tone = (ok: boolean): "hit" | "miss" => (ok || mark.correct ? "hit" : "miss")
  const numberCell = (value: string, arrow: KimArrow) => {
    const cellTone = tone(arrow === "equal")
    return (
      <TableCell className="p-0.5 text-center align-middle bg-slate-900/75 first:pl-2 last:pr-2 first:border-l last:border-r border-white/10">
        <Cell tone={cellTone} srStatus={mark.correct ? TONE_LABELS.hit : ARROW_LABELS[arrow]}>
          <span className="flex flex-col items-center">
            {value}
            {ARROWS[arrow] && (
              <span aria-hidden="true" className="text-sm leading-none">
                {ARROWS[arrow]}
              </span>
            )}
          </span>
        </Cell>
      </TableCell>
    )
  }
  const natTone = tone(mark.nat)
  const groupTone = tone(mark.group)
  const clubsTone: "hit" | "near" | "miss" = mark.correct ? "hit" : mark.clubs.length > 0 ? "near" : "miss"

  return (
    <TableBody className="before:table-row before:h-1.5 before:content-['']">
      <TableRow>
        <TableHead
          scope="rowgroup"
          colSpan={7}
          className="rounded-t-xl border-x border-t border-white/10 bg-slate-900/75 px-3 pt-2 pb-1 text-left text-sm font-bold text-white"
        >
          <span className="block truncate">{name}</span>
        </TableHead>
      </TableRow>
      <TableRow>
        <TableCell className="p-0.5 pl-2 text-center align-middle border-l border-white/10 bg-slate-900/75">
          <Cell tone={natTone} title={row.nat} srStatus={TONE_LABELS[natTone]}>
            <Flag country={row.nat} className="h-3.5 w-5" />
          </Cell>
        </TableCell>
        <TableCell className="p-0.5 text-center align-middle bg-slate-900/75">
          <Cell tone={groupTone} srStatus={TONE_LABELS[groupTone]}>
            {KIM_GROUPS[row.group]}
          </Cell>
        </TableCell>
        {numberCell(kimSeasonLabel(row.first), mark.first)}
        {numberCell(kimSeasonLabel(row.last), mark.last)}
        {numberCell(String(row.clubs.length), mark.teams)}
        {numberCell(String(row.goals), mark.goals)}
        {numberCell(String(row.apps), mark.apps)}
      </TableRow>
      <TableRow>
        <TableCell
          colSpan={7}
          className="rounded-b-xl border-x border-b border-white/10 bg-slate-900/75 px-2 pt-0.5 pb-2"
        >
          <Cell tone={clubsTone} srStatus={mark.clubs.length > 0 || mark.correct ? TONE_LABELS[clubsTone] : undefined}>
            <span className="mr-1.5 shrink-0 font-normal text-white/70">Ortak kulüp</span>
            {mark.clubs.length > 0 ? (
              mark.clubs.map((club) => club.name).join(", ")
            ) : (
              <>
                <span aria-hidden="true">—</span>
                <span className="sr-only">Ortak kulüp yok</span>
              </>
            )}
          </Cell>
        </TableCell>
      </TableRow>
    </TableBody>
  )
}

export function KimGame() {
  const { daily, error } = useDailyPuzzle("kim")
  const { players, error: playersError } = usePlayers()
  const storageKey = daily ? `kim:${daily.dateKey}:${kimPuzzleId(daily.puzzle)}` : null
  const { state, setState, ready } = useStoredState<KimState>(storageKey, kimInitialState)
  const [message, setMessage] = useState<string | null>(null)
  const announce = useAnnounce()

  const puzzle = daily?.puzzle
  const finished = Boolean(puzzle && ready && kimFinished(puzzle, state))
  const rows =
    puzzle && players
      ? state.guesses.flatMap((guess) => {
          const row = kimRow(players, guess.player)
          return row ? [{ guess, row, mark: kimMarks(puzzle, guess.player, row) }] : []
        })
      : []

  const guess = (player: PlayerOption) => {
    if (!puzzle || !players || !kimRow(players, player.id)) return
    const outcome = kimGuess(puzzle, state, { player: player.id, name: player.name })
    const nextMessage = outcome.result === "duplicate" ? "Bu oyuncuyu zaten denedin." : null
    setState(outcome.state)
    if (nextMessage && nextMessage === message) {
      announce(nextMessage, "assertive")
    }
    setMessage(nextMessage)
    if (outcome.result !== "duplicate") {
      if (kimFinished(puzzle, outcome.state)) {
        const prefix = kimSolved(puzzle, outcome.state) ? "Kazandın" : "Kaybettin"
        announce(`${prefix}. ${puzzle.name}. ${kimLine(puzzle)}`, "polite")
      } else {
        const remaining = KIM_GUESSES - outcome.state.guesses.length
        announce(`${player.name} eklendi. Kalan hak: ${remaining}.`, "polite")
      }
    }
  }

  return (
    <GameShell
      game="kim"
      wide
      number={daily?.number}
      rules={RULES}
      finished={finished}
      error={error ?? playersError}
      loading={!daily || !ready || !players}
    >
      {puzzle && (
        <>
          {finished ? (
            <div
              className={`rounded-xl border px-4 py-3 text-center ${
                kimSolved(puzzle, state)
                  ? "bg-emerald-600/70 border-solid border-emerald-300/80"
                  : "bg-red-700/60 border-dashed border-red-300/80"
              }`}
            >
              <div className="mb-1 flex justify-center">
                <StatusIndicator
                  status={kimSolved(puzzle, state) ? "correct" : "wrong"}
                  label={kimSolved(puzzle, state) ? "Kazandın" : "Kaybettin"}
                  variant="pill"
                />
              </div>
              <div className="text-lg font-bold">{puzzle.name}</div>
              <div className="text-xs text-white/85">{kimLine(puzzle)}</div>
            </div>
          ) : (
            <>
              <div className="text-sm text-slate-300">
                Kalan hak: <span className="font-bold text-white">{KIM_GUESSES - state.guesses.length}</span>
              </div>
              <PlayerSearch onSelect={guess} hints="years" />
            </>
          )}
          <StatusMessage as="p" variant="alert" className="text-sm text-amber-300 text-center">
            {!finished ? message : null}
          </StatusMessage>

          <Table className="table-fixed border-separate border-spacing-0">
            <TableCaption className="sr-only">Kim tahmin tablosu</TableCaption>
            {/* Uyruk, Mevki, İlk sezon, Son sezon, takım sayısı, Gol, Maç — 3/5/6.5/6.5/3.6(sm:6.5)/3.4/3.4 ratios */}
            <colgroup>
              <col className="w-[9.6%] sm:w-[8.9%]" />
              <col className="w-[15.9%] sm:w-[14.6%]" />
              <col className="w-[20.7%] sm:w-[18.9%]" />
              <col className="w-[20.7%] sm:w-[18.9%]" />
              <col className="w-[11.5%] sm:w-[18.9%]" />
              <col className="w-[10.8%] sm:w-[9.9%]" />
              <col className="w-[10.8%] sm:w-[9.9%]" />
            </colgroup>
            <TableHeader>
              <TableRow className="text-center text-[11px] leading-tight text-slate-400">
                <TableHead scope="col" className="rounded-l-lg bg-white/5 px-1 py-1.5 text-center font-normal">
                  Uyruk
                </TableHead>
                <TableHead scope="col" className="bg-white/5 px-1 py-1.5 text-center font-normal">
                  Mevki
                </TableHead>
                <TableHead scope="col" className="bg-white/5 px-1 py-1.5 text-center font-normal">
                  İlk sezon
                </TableHead>
                <TableHead scope="col" className="bg-white/5 px-1 py-1.5 text-center font-normal">
                  Son sezon
                </TableHead>
                <TableHead scope="col" className="bg-white/5 px-1 py-1.5 text-center font-normal">
                  <span className="sm:hidden">Takım sayısı</span>
                  <span className="hidden sm:inline">Süper Lig&apos;de oynadığı takım sayısı</span>
                </TableHead>
                <TableHead scope="col" className="bg-white/5 px-1 py-1.5 text-center font-normal">
                  Gol
                </TableHead>
                <TableHead scope="col" className="rounded-r-lg bg-white/5 px-1 py-1.5 text-center font-normal">
                  Maç
                </TableHead>
              </TableRow>
            </TableHeader>
            {[...rows].reverse().map(({ guess: entry, row, mark }) => (
              <GuessRow key={entry.player} name={entry.name} row={row} mark={mark} />
            ))}
          </Table>

          {!finished && state.guesses.length > 0 && (
            <Button
              onClick={() => {
                setState(kimGiveUp(state))
                setMessage(null)
                announce(`Kaybettin. ${puzzle.name}. ${kimLine(puzzle)}`, "polite")
              }}
              className="bg-slate-700 hover:bg-slate-600 text-white rounded-xl"
            >
              Pes et
            </Button>
          )}

          {finished && daily && (
            <ResultPanel
              game="kim"
              dateKey={daily.dateKey}
              score={kimScore(puzzle, state)}
              shareText={kimShareText(
                rows.map(({ mark }) => mark),
                daily.number,
                `${SHARE_ORIGIN}${NEW_GAMES.kim.path}`
              )}
            />
          )}
        </>
      )}
    </GameShell>
  )
}
