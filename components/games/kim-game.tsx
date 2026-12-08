"use client"

import { type ReactNode, useEffect, useState } from "react"
import { GameShell } from "@/components/games/game-shell"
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
  "Her tahminde oyuncunun uyruğu, mevkisi (kaleci, defans, orta saha, forvet), gizli oyuncuyla ortak kulüpleri, ilk Süper Lig sezonu, golü ve maçı gösterilir.",
  "Yeşil aynı demek. ↑ gizli oyuncununki daha yüksek ya da daha geç, ↓ daha düşük ya da daha erken.",
  "2000/01–2025/26 sezonları sayılır; gol ve maçlar 2025/26 sonuna kadardır. İlk Süper Lig sezonu 2000/01 ya da öncesi olan oyuncular ≤2000/01 yazılır.",
  "Gizli oyuncunun ilk Süper Lig sezonu 2001/02 ya da sonrası.",
]

const ARROWS: Record<KimArrow, string> = { up: "↑", down: "↓", equal: "" }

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

function Cell({ tone, title, children }: { tone: "hit" | "near" | "miss"; title?: string; children: ReactNode }) {
  const colors = { hit: "bg-emerald-600/70", near: "bg-amber-500/60", miss: "bg-slate-700/60" }
  return (
    <div
      title={title}
      className={`flex min-h-[2.25rem] items-center justify-center rounded-lg px-1 text-xs font-bold leading-tight ${colors[tone]}`}
    >
      {children}
    </div>
  )
}

function GuessRow({ name, row, mark }: { name: string; row: KimRow; mark: KimMarks }) {
  const tone = (ok: boolean) => (ok || mark.correct ? "hit" : "miss")
  const number = (value: string, arrow: KimArrow) => (
    <Cell tone={tone(arrow === "equal")}>
      {value}
      {ARROWS[arrow] && <span className="ml-0.5 text-sm">{ARROWS[arrow]}</span>}
    </Cell>
  )
  return (
    <li className="glass rounded-xl p-2">
      <div className="mb-1.5 px-1 text-sm font-bold truncate">{name}</div>
      <div className="grid grid-cols-5 gap-1 text-center">
        <Cell tone={tone(mark.nat)} title={row.nat}>
          {row.flag ? <span className="text-lg">{row.flag}</span> : row.nat}
        </Cell>
        <Cell tone={tone(mark.group)}>{KIM_GROUPS[row.group]}</Cell>
        {number(kimSeasonLabel(row.first), mark.first)}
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
      number={daily?.number}
      rules={RULES}
      finished={finished}
      error={error ?? playersError}
      loading={!daily || !ready || !players}
    >
      {puzzle && (
        <>
          {finished ? (
            <div className={`rounded-xl px-4 py-3 text-center ${kimSolved(puzzle, state) ? "bg-emerald-600/70" : "bg-red-700/60"}`}>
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

          {rows.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <div className="grid grid-cols-5 gap-1 px-2 text-center text-[11px] text-slate-400">
                <span>Uyruk</span>
                <span>Mevki</span>
                <span>İlk sezon</span>
                <span>Gol</span>
                <span>Maç</span>
              </div>
              <ul className="flex flex-col gap-1.5">
                {[...rows].reverse().map(({ guess: entry, row, mark }) => (
                  <GuessRow key={entry.player} name={entry.name} row={row} mark={mark} />
                ))}
              </ul>
            </div>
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
