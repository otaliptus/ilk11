"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { GameShell } from "@/components/games/game-shell"
import { ResultPanel } from "@/components/games/result-panel"
import { useDailyPuzzle, useStoredState } from "@/lib/games/client"
import {
  ESLE_TRIES,
  type EsleState,
  esleAnswer,
  esleCanSubmit,
  esleFinished,
  esleInitialState,
  esleLocked,
  eslePair,
  eslePairs,
  eslePuzzleId,
  esleScore,
  esleShareText,
  esleSubmit,
} from "@/lib/games/esle"
import { NEW_GAMES, SHARE_ORIGIN } from "@/lib/games/meta"
import type { EslePuzzle } from "@/lib/games/types"

const RULES = [
  "Her oyuncuyu Süper Lig'de en çok maça çıktığı kulüple eşleştir.",
  "Önce oyuncuya, sonra kulübe dokun. Kontrol et'e basana kadar eşleri değiştirebilirsin.",
  `Doğru eşler yeşil olur ve kilitlenir. ${ESLE_TRIES} hakkın var.`,
  "Maçlar 2000/01–2025/26 sezonlarından sayılır.",
]

// A player's apps at the five clubs, most first.
function Apps({ puzzle, index }: { puzzle: EslePuzzle; index: number }) {
  const apps = puzzle.clubs
    .map((club, column) => ({ club, apps: puzzle.players[index].apps[column] }))
    .sort((a, b) => b.apps - a.apps)
  return (
    <div className="text-xs text-slate-300">
      {apps.map(({ club, apps: value }, position) => (
        <span key={club.id}>
          {position > 0 && " · "}
          <span className={position === 0 ? "font-bold text-white" : undefined}>
            {club.name} {value}
          </span>
        </span>
      ))}
    </div>
  )
}

export function EsleGame() {
  const { daily, error } = useDailyPuzzle("esle")
  const storageKey = daily ? `esle:${daily.dateKey}:${eslePuzzleId(daily.puzzle)}` : null
  const { state, setState, ready } = useStoredState<EsleState>(storageKey, esleInitialState)
  const [selected, setSelected] = useState<number | null>(null)

  const puzzle = daily?.puzzle
  const finished = Boolean(puzzle && ready && esleFinished(puzzle, state))
  const pairs = puzzle ? eslePairs(puzzle, state) : []
  const locked = puzzle ? esleLocked(puzzle, state) : []
  const name = (club: number | null) => puzzle?.clubs.find((entry) => entry.id === club)?.name

  const tapPlayer = (index: number) => {
    if (!finished && !locked[index]) setSelected(index)
  }

  const tapClub = (club: number) => {
    if (!puzzle || selected === null) return
    const next = eslePair(puzzle, state, selected, club)
    setState(next)
    const nextLocked = esleLocked(puzzle, next)
    const open = eslePairs(puzzle, next).findIndex((entry, index) => entry === null && !nextLocked[index])
    setSelected(open >= 0 ? open : null)
  }

  const submit = () => {
    if (!puzzle) return
    setSelected(null)
    setState(esleSubmit(puzzle, state))
  }

  return (
    <GameShell game="esle" number={daily?.number} rules={RULES} finished={finished} error={error} loading={!daily || !ready}>
      {puzzle && daily && !finished && (
        <>
          <ul className="flex flex-col gap-2">
            {puzzle.players.map((player, index) => {
              const tone = locked[index]
                ? "bg-emerald-600/40 border-emerald-400/50"
                : selected === index
                  ? "bg-fuchsia-700/40 border-fuchsia-300"
                  : "bg-slate-800/70 border-white/10 hover:bg-slate-700/70"
              return (
                <li key={player.id}>
                  <button
                    type="button"
                    onClick={() => tapPlayer(index)}
                    disabled={locked[index]}
                    className={`w-full flex items-center gap-3 rounded-xl border px-3 py-3 text-left transition-colors ${tone}`}
                  >
                    <span className="flex-1 min-w-0 font-bold text-white">{player.name}</span>
                    <span className={`flex-shrink-0 text-sm ${pairs[index] === null ? "text-slate-500" : "text-slate-100"}`}>
                      {name(pairs[index]) ?? "—"}
                      {locked[index] && " ✓"}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>

          <div className="flex flex-wrap justify-center gap-2">
            {puzzle.clubs.map((club) => {
              const holder = pairs.indexOf(club.id)
              const done = holder >= 0 && locked[holder]
              const tone = done
                ? "bg-emerald-600/40 border-emerald-400/50 text-white"
                : holder >= 0
                  ? "bg-fuchsia-900/30 border-fuchsia-400/30 text-slate-400"
                  : "bg-slate-800/70 border-white/15 text-white hover:bg-slate-700/70"
              return (
                <button
                  key={club.id}
                  type="button"
                  onClick={() => tapClub(club.id)}
                  disabled={done || selected === null}
                  className={`w-[calc(50%-0.25rem)] rounded-xl border px-2 py-3 text-sm font-bold transition-colors ${tone}`}
                >
                  {club.name}
                </button>
              )
            })}
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="text-sm text-slate-300">
              Kalan hak: <span className="font-bold text-white">{ESLE_TRIES - state.tries.length}</span>
            </div>
            <Button
              onClick={submit}
              disabled={!esleCanSubmit(puzzle, state)}
              className="bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl disabled:opacity-50"
            >
              Kontrol et
            </Button>
          </div>
        </>
      )}

      {puzzle && daily && finished && (
        <>
          <ul className="flex flex-col gap-2">
            {puzzle.players.map((player, index) => (
              <li
                key={player.id}
                className={`rounded-xl border px-3 py-2 ${locked[index] ? "bg-emerald-900/40 border-emerald-400/30" : "bg-red-900/30 border-red-400/30"}`}
              >
                <div className="flex items-center gap-3">
                  <span className="flex-1 min-w-0 font-bold text-white">{player.name}</span>
                  <span className="flex-shrink-0 text-sm text-slate-100">{name(esleAnswer(puzzle)[index])}</span>
                </div>
                <Apps puzzle={puzzle} index={index} />
              </li>
            ))}
          </ul>
          <ResultPanel
            game="esle"
            dateKey={daily.dateKey}
            score={esleScore(puzzle, state)}
            shareText={esleShareText(puzzle, state, daily.number, `${SHARE_ORIGIN}${NEW_GAMES.esle.path}`)}
          />
        </>
      )}
    </GameShell>
  )
}
