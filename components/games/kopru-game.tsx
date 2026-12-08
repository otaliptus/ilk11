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
  type KopruBoard,
  kopruBoard,
  kopruFinished,
  kopruGuess,
  kopruInitialState,
  kopruLink,
  kopruLinkLabel,
  kopruPath,
  kopruPuzzleId,
  kopruScore,
  kopruShareText,
  kopruTeams,
} from "@/lib/games/kopru"
import { NEW_GAMES, SHARE_ORIGIN } from "@/lib/games/meta"
import type { KopruPlayer, KopruPuzzle } from "@/lib/games/types"

const BUILD_ID = process.env.NEXT_PUBLIC_BUILD_ID ?? "dev"

const RULES = [
  "Üstteki oyuncuyu alttaki oyuncuya takım arkadaşları üzerinden bağla.",
  "Takım arkadaşı: aynı sezon aynı kulüpte, ikisi de en az 10 Süper Lig maçına çıkmış oyuncular. 2000/01–2025/26 sezonları sayılır.",
  "Köprü iki uçtan da kurulabilir: tahmin, iki taraftan birindeki herhangi bir oyuncunun takım arkadaşıysa o tarafa eklenir.",
  "Bağlanmayan tahmin kenarda bekler; sonradan bir takım arkadaşı eklenirse köprüye katılır. İki taraf birleşince köprü tamamlanır.",
  `${KOPRU_GUESSES} hakkın var. Her tahmin bir hak harcar.`,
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

// One side of an unfinished bridge: each placed player with the teammate and club-season that link him.
function Side({ nodes, names, side }: { nodes: KopruBoard["nodes"]; names: Map<number, string>; side: "a" | "b" }) {
  const list = nodes.filter((node) => node.side === side)
  if (list.length === 0) return null
  return (
    <ul className={`ml-[5px] flex flex-col gap-1.5 border-l-2 border-indigo-400/50 pl-4 ${side === "a" ? "pt-2" : "pb-2"}`}>
      {(side === "a" ? list : [...list].reverse()).map((node) => (
        <li key={node.player}>
          <div className="text-slate-100">{node.name}</div>
          <div className="text-xs text-slate-400">
            {names.get(node.parent)} · {kopruLinkLabel(node.link)}
          </div>
        </li>
      ))}
    </ul>
  )
}

function Board({ puzzle, board, teams }: { puzzle: KopruPuzzle; board: KopruBoard; teams: KopruTeams }) {
  const path = kopruPath(puzzle, board)
  if (path) return <Route players={path} teams={teams} open={false} />
  const names = new Map([
    [puzzle.a.id, puzzle.a.name],
    [puzzle.b.id, puzzle.b.name],
    ...board.nodes.map((node): [number, string] => [node.player, node.name]),
  ])
  const end = (player: KopruPlayer) => (
    <div className="flex items-center gap-3">
      <span className="h-3 w-3 flex-shrink-0 rounded-full bg-indigo-400" />
      <span className="font-bold text-white">{player.name}</span>
    </div>
  )
  return (
    <div className="flex flex-col">
      {end(puzzle.a)}
      <Side nodes={board.nodes} names={names} side="a" />
      <div className="ml-[5px] border-l-2 border-dashed border-slate-600 py-3 pl-4 text-xs text-slate-500">?</div>
      <Side nodes={board.nodes} names={names} side="b" />
      {end(puzzle.b)}
    </div>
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
  const board = puzzle && teams ? kopruBoard(puzzle, state, teams) : null

  const guess = (player: PlayerOption) => {
    if (!puzzle || !teams) return
    const outcome = kopruGuess(puzzle, state, teams, { player: player.id, name: player.name })
    setState(outcome.state)
    setMessage(
      outcome.result === "duplicate" ? "Bu oyuncu zaten kullanıldı." : outcome.result === "no" ? "Henüz bağlanmadı, kenarda bekliyor." : null
    )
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
      {puzzle && daily && teams && board && (
        <>
          <div className="glass rounded-2xl px-4 py-3">
            <Board puzzle={puzzle} board={board} teams={teams} />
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
          {message && !finished && <p className="text-sm text-amber-300 text-center">{message}</p>}

          {board.pending.length > 0 && (
            <div className="flex flex-col gap-1">
              <div className="text-xs text-slate-400">Bekleyen</div>
              <ul className="flex flex-wrap gap-1.5">
                {board.pending.map((entry) => (
                  <li key={entry.player} className="rounded-lg bg-slate-800/80 px-3 py-1.5 text-sm text-slate-300">
                    {entry.name}
                  </li>
                ))}
              </ul>
            </div>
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
