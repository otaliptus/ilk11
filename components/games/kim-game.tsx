"use client"

import { type ReactNode, useEffect, useState } from "react"
import { Flag } from "@/components/games/flag"
import { GameShell } from "@/components/games/game-shell"
import { Button } from "@/components/ui/button"
import { StatusIndicator, type StatusKind } from "@/components/ui/status-indicator"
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

// Uyruk, Mevki, İlk sezon, Son sezon, takım sayısı, Gol, Maç, sized to their widest value to fit a 390px screen. From
// sm, the page is wider and the takım sayısı column takes its full header.
const COLUMNS =
  "grid grid-cols-[minmax(0,3fr)_minmax(0,5fr)_minmax(0,6.5fr)_minmax(0,6.5fr)_minmax(0,3.6fr)_minmax(0,3.4fr)_minmax(0,3.4fr)] sm:grid-cols-[minmax(0,3fr)_minmax(0,5fr)_minmax(0,6.5fr)_minmax(0,6.5fr)_minmax(0,6.5fr)_minmax(0,3.4fr)_minmax(0,3.4fr)] gap-1"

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

function Cell({ tone, title, children }: { tone: "hit" | "near" | "miss"; title?: string; children: ReactNode }) {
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
      <StatusIndicator status={status} variant="corner" size="xxs" />
    </div>
  )
}

function GuessRow({ name, row, mark }: { name: string; row: KimRow; mark: KimMarks }) {
  const tone = (ok: boolean) => (ok || mark.correct ? "hit" : "miss")
  const number = (value: string, arrow: KimArrow) => (
    <Cell tone={tone(arrow === "equal")}>
      <span className="flex flex-col items-center">
        {value}
        {ARROWS[arrow] && <span className="text-sm leading-none">{ARROWS[arrow]}</span>}
      </span>
    </Cell>
  )
  return (
    <li className="glass rounded-xl p-2">
      <div className="mb-1.5 px-1 text-sm font-bold truncate">{name}</div>
      <div className={`${COLUMNS} text-center`}>
        <Cell tone={tone(mark.nat)} title={row.nat}>
          <Flag country={row.nat} className="h-3.5 w-5" />
        </Cell>
        <Cell tone={tone(mark.group)}>{KIM_GROUPS[row.group]}</Cell>
        {number(kimSeasonLabel(row.first), mark.first)}
        {number(kimSeasonLabel(row.last), mark.last)}
        {number(String(row.clubs.length), mark.teams)}
        {number(String(row.goals), mark.goals)}
        {number(String(row.apps), mark.apps)}
      </div>
      <div className="mt-1">
        <Cell tone={mark.correct ? "hit" : mark.clubs.length > 0 ? "near" : "miss"}>
          <span className="mr-1.5 shrink-0 font-normal text-white/70">Ortak kulüp</span>
          {mark.clubs.length > 0 ? mark.clubs.map((club) => club.name).join(", ") : "—"}
        </Cell>
      </div>
    </li>
  )
}

export function KimGame() {
  const { daily, error } = useDailyPuzzle("kim")
  const { players, error: playersError } = usePlayers()
  const storageKey = daily ? `kim:${daily.dateKey}:${kimPuzzleId(daily.puzzle)}` : null
  const { state, setState, ready } = useStoredState<KimState>(storageKey, kimInitialState)
  const [message, setMessage] = useState<string | null>(null)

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
    setState(outcome.state)
    setMessage(outcome.result === "duplicate" ? "Bu oyuncuyu zaten denedin." : null)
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
          {message && <p className="text-sm text-amber-300 text-center">{message}</p>}

          <div className="flex flex-col gap-1.5">
            <div className={`${COLUMNS} items-center rounded-lg bg-white/5 px-2 py-1 text-center text-[11px] leading-tight text-slate-400`}>
              <span>Uyruk</span>
              <span>Mevki</span>
              <span>İlk sezon</span>
              <span>Son sezon</span>
              <span>
                <span className="sm:hidden">Takım sayısı</span>
                <span className="hidden sm:inline">Süper Lig&apos;de oynadığı takım sayısı</span>
              </span>
              <span>Gol</span>
              <span>Maç</span>
            </div>
            <ul className="flex flex-col gap-1.5">
              {[...rows].reverse().map(({ guess: entry, row, mark }) => (
                <GuessRow key={entry.player} name={entry.name} row={row} mark={mark} />
              ))}
            </ul>
          </div>

          {!finished && state.guesses.length > 0 && (
            <Button
              onClick={() => {
                setState(kimGiveUp(state))
                setMessage(null)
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
