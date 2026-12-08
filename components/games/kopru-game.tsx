"use client"

import { useEffect, useState } from "react"
import { GameShell } from "@/components/games/game-shell"
import { PlayerSearch } from "@/components/games/player-search"
import { ResultPanel } from "@/components/games/result-panel"
import { type PlayerOption, useDailyPuzzle, useStoredState } from "@/lib/games/client"
import {
  KOPRU_GUESSES,
  type KopruSquads,
  type KopruState,
  type KopruTeams,
  kopruFinished,
  kopruGuess,
  kopruInitialState,
  kopruLink,
  kopruLinkLabel,
  kopruPuzzleId,
  kopruScore,
  kopruShareText,
  kopruSolved,
  kopruTeams,
} from "@/lib/games/kopru"
import { NEW_GAMES, SHARE_ORIGIN } from "@/lib/games/meta"
import type { KopruPlayer } from "@/lib/games/types"

const BUILD_ID = process.env.NEXT_PUBLIC_BUILD_ID ?? "dev"

const RULES = [
  "Üstteki oyuncuyu alttaki oyuncuya takım arkadaşları üzerinden bağla.",
  "Takım arkadaşı: aynı sezon aynı kulüpte, ikisi de en az 10 Süper Lig maçına çıkmış oyuncular. 2000/01–2025/26 sezonları sayılır.",
  "Her tahmin zincirdeki son oyuncunun takım arkadaşı olmalı. Son oyuncu alttaki oyuncunun takım arkadaşıysa zincir tamamlanır.",
  `${KOPRU_GUESSES} hakkın var. Kabul edilen ve edilmeyen her tahmin bir hak harcar.`,
]

function useTeams() {
  const [teams, setTeams] = useState<KopruTeams | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    fetch(`/data/games/squads.json?v=${encodeURIComponent(BUILD_ID)}`)
      .then((res) => {
        if (!res.ok) throw new Error(`Oyun yüklenemedi (${res.status})`)
        return res.json() as Promise<KopruSquads>
      })
      .then((squads) => {
        if (!cancelled) setTeams(kopruTeams(squads))
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Oyun yüklenemedi")
      })
    return () => {
      cancelled = true
    }
  }, [])

  return { teams, error }
}

// Players top to bottom with the club-season that links each to the one above; open leaves a gap before the last.
function Route({ players, teams, open }: { players: KopruPlayer[]; teams: KopruTeams; open: boolean }) {
  return (
    <ol className="flex flex-col">
      {players.map((player, index) => {
        const end = index === 0 || index === players.length - 1
        const gap = open && index === players.length - 1
        const link = index > 0 && !gap ? kopruLink(teams, players[index - 1].id, player.id) : null
        return (
          <li key={`${index}-${player.id}`}>
            {index > 0 && (
              <div
                className={`ml-[5px] border-l-2 pl-4 text-xs ${
                  gap ? "border-dashed border-slate-600 py-3 text-slate-500" : "border-indigo-400/50 py-1.5 text-slate-400"
                }`}
              >
                {gap ? "?" : link && kopruLinkLabel(link)}
              </div>
            )}
            <div className="flex items-center gap-3">
              <span className={`h-3 w-3 flex-shrink-0 rounded-full ${end ? "bg-indigo-400" : "bg-slate-300"}`} />
              <span className={end ? "font-bold text-white" : "text-slate-100"}>{player.name}</span>
            </div>
          </li>
        )
      })}
    </ol>
  )
}

export function KopruGame() {
  const { daily, error } = useDailyPuzzle("kopru")
  const { teams, error: teamsError } = useTeams()
  const storageKey = daily ? `kopru:${daily.dateKey}:${kopruPuzzleId(daily.puzzle)}` : null
  const { state, setState, ready } = useStoredState<KopruState>(storageKey, kopruInitialState)
  const [message, setMessage] = useState<string | null>(null)

  const puzzle = daily?.puzzle
  const finished = Boolean(puzzle && teams && ready && kopruFinished(puzzle, state, teams))

  const guess = (player: PlayerOption) => {
    if (!puzzle || !teams) return
    const outcome = kopruGuess(puzzle, state, teams, { player: player.id, name: player.name })
    setState(outcome.state)
    setMessage(outcome.result === "duplicate" ? "Bu oyuncu zaten kullanıldı." : null)
  }

  return (
    <GameShell
      game="kopru"
      number={daily?.number}
      rules={RULES}
      finished={finished}
      error={error ?? teamsError}
      loading={!daily || !ready || !teams}
    >
      {puzzle && daily && teams && (
        <>
          <div className="glass rounded-2xl px-4 py-3">
            <Route
              players={[
                puzzle.a,
                ...state.guesses.filter((entry) => entry.ok).map((entry) => ({ id: entry.player, name: entry.name })),
                puzzle.b,
              ]}
              teams={teams}
              open={!kopruSolved(puzzle, state, teams)}
            />
          </div>

          <div className="flex justify-between text-sm text-slate-300">
            <span>
              En kısa: <span className="font-bold text-white">{puzzle.route.length} ara oyuncu</span>
            </span>
            {!finished && (
              <span>
                Kalan hak: <span className="font-bold text-white">{KOPRU_GUESSES - state.guesses.length}</span>
              </span>
            )}
          </div>

          {!finished && <PlayerSearch onSelect={guess} hints="years" />}
          {message && <p className="text-sm text-amber-300 text-center">{message}</p>}

          {state.guesses.some((entry) => !entry.ok) && (
            <ul className="flex flex-col gap-1">
              {state.guesses
                .filter((entry) => !entry.ok)
                .map((entry, index) => (
                  <li key={`${index}-${entry.player}`} className="rounded-lg bg-red-900/30 px-3 py-1.5 text-sm text-red-200">
                    ✗ {entry.name}
                  </li>
                ))}
            </ul>
          )}

          {finished && (
            <>
              <div className="glass rounded-2xl px-4 py-3">
                <div className="mb-2 text-xs text-slate-400">En kısa yol</div>
                <Route players={[puzzle.a, ...puzzle.route, puzzle.b]} teams={teams} open={false} />
              </div>
              <ResultPanel
                game="kopru"
                dateKey={daily.dateKey}
                score={kopruScore(puzzle, state, teams)}
                shareText={kopruShareText(puzzle, state, teams, daily.number, `${SHARE_ORIGIN}${NEW_GAMES.kopru.path}`)}
              />
            </>
          )}
        </>
      )}
    </GameShell>
  )
}
