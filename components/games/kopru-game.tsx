"use client"

import { STATS_LABEL } from "@/lib/games/season"
import { useEffect, useId, useMemo, useRef, useState } from "react"
import { GameShell } from "@/components/games/game-shell"
import { Button } from "@/components/ui/button"
import { GameScore } from "@/components/ui/game-score"
import { StatusMessage } from "@/components/ui/status-message"
import { useAnnounce } from "@/components/live-announcer"
import { PlayerSearch } from "@/components/games/player-search"
import { ResultPanel } from "@/components/games/result-panel"
import { type PlayerOption, useDailyPuzzle, usePlayerIndex, useStoredState } from "@/lib/games/client"
import { isFocusableElement, useCompletionFocus, useFocusReturn } from "@/lib/games/use-focus-return"
import {
  KOPRU_GUESSES,
  KOPRU_MIN_APPS,
  type KopruSquads,
  type KopruState,
  type KopruTeams,
  type KopruChains,
  kopruBench,
  kopruChains,
  kopruFinished,
  kopruFromBench,
  kopruGiveUp,
  kopruGuess,
  kopruInitialState,
  kopruLink,
  kopruLinkLabel,
  kopruMisses,
  kopruPuzzleId,
  kopruScore,
  kopruRoutes,
  kopruShareText,
  kopruSolved,
  kopruTeams,
  kopruToBench,
} from "@/lib/games/kopru"
import { NEW_GAMES, SHARE_ORIGIN } from "@/lib/games/meta"
import type { KopruPuzzle } from "@/lib/games/types"

const BUILD_ID = process.env.NEXT_PUBLIC_BUILD_ID ?? "dev"

const RULES = [
  "Üstteki oyuncuyu alttaki oyuncuya takım arkadaşlarından bir zincirle bağla. En kısa yoldan uzun zincir de olur.",
  `Takım arkadaşı sayılmaları için iki oyuncunun da 1985/86–${STATS_LABEL} arasında aynı sezonda aynı takımda en az ${KOPRU_MIN_APPS} Süper Lig maçına çıkması gerekir.`,
  "Tahmin zincirdeki herhangi bir oyuncuyla oynamışsa zincire eklenir ve hak harcamaz. Ortadaki bir oyuncuya bağlanırsa ondan sonrakiler yedeğe döner.",
  "Kimseyle oynamamışsa yedeğe gider ve bir hak harcar.",
  "Yedekteki oyuncuya dokunursan zincire eklenir, uçtaki oyuncuya dokunursan yedeğe döner. Bunlar hak harcamaz.",
  `${KOPRU_GUESSES} yanlış hakkın var.`,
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
// Every shortest route, the puzzle's own first.
export function AllRoutes({ puzzle, teams, paths }: { puzzle: KopruPuzzle; teams: KopruTeams; paths?: number[][] }) {
  const headingId = useId()
  const { players } = usePlayerIndex("players")
  const names = useMemo(() => new Map((players ?? []).map((player) => [player.id, player.name])), [players])
  const routes = useMemo(() => {
    const own = puzzle.route.map((player) => player.id).join("-")
    const name = (route: number[]) => route.map((id) => names.get(id) ?? "").join(" ")
    return [...(paths ?? kopruRoutes(teams, puzzle.a.id, puzzle.b.id))].sort(
      (x, y) => Number(y.join("-") === own) - Number(x.join("-") === own) || name(x).localeCompare(name(y), "tr")
    )
  }, [puzzle, teams, names, paths])
  if (!routes.length) return null
  return (
    <div className="glass rounded-2xl px-4 py-3">
      <div id={headingId} className="mb-1 text-xs text-slate-400">
        En kısa yollar ({routes.length})
      </div>
      <div role="region" tabIndex={0} aria-labelledby={headingId} className="max-h-80 overflow-y-auto rounded-lg">
        <ul className="divide-y divide-white/5">
          {routes.map((route) => {
            const chain = [puzzle.a.id, ...route, puzzle.b.id]
            const links = chain.slice(1).map((id, index) => kopruLink(teams, chain[index], id))
            return (
              <li key={route.join("-")} className="py-2">
                <div className="text-sm font-bold text-white">{route.map((id) => names.get(id) ?? "…").join(" → ")}</div>
                <div className="text-[11px] text-slate-400">{links.map((link) => (link ? kopruLinkLabel(link) : "")).join(" · ")}</div>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}

function Dot({ end }: { end: boolean }) {
  return <span className={`h-3 w-3 flex-shrink-0 rounded-full ${end ? "bg-indigo-400" : "bg-slate-300"}`} />
}

function LinkLine({ label, unresolved }: { label: string; unresolved?: boolean }) {
  return (
    <div
      className={`ml-[5px] border-l-2 pl-4 text-xs ${
        unresolved ? "border-solid border-slate-600 py-3 text-muted-foreground" : "border-indigo-400/50 py-1.5 text-slate-400"
      }`}
    >
      {label}
    </div>
  )
}

// a, the chain below it, the gap, the chain above b, b. The player at an open end can be sent to the bench.
function Chain({
  puzzle,
  chains,
  names,
  teams,
  solved,
  onBench,
}: {
  puzzle: KopruPuzzle
  chains: KopruChains
  names: Map<number, string>
  teams: KopruTeams
  solved: boolean
  onBench: ((player: number) => void) | null
}) {
  const top = [puzzle.a.id, ...chains.top]
  const bottom = [...chains.bottom, puzzle.b.id]
  const label = (a: number, b: number) => {
    const link = kopruLink(teams, a, b)
    return link ? kopruLinkLabel(link) : ""
  }
  const row = (player: number, isEnd: boolean, movable: boolean) => (
    <div className="flex items-center gap-3">
      <Dot end={isEnd} />
      <span className={`flex-1 ${isEnd ? "font-bold text-white" : "text-slate-100"}`}>{names.get(player)}</span>
      {movable && onBench && (
        <button
          type="button"
          onClick={() => onBench(player)}
          className="rounded-md border border-white/15 px-2 py-0.5 text-xs text-slate-300 hover:bg-white/10"
        >
          Yedeğe al
        </button>
      )}
    </div>
  )
  return (
    <div className="flex flex-col">
      {top.map((player, index) => (
        <div key={player}>
          {index > 0 && <LinkLine label={label(top[index - 1], player)} />}
          {row(player, index === 0, index > 0 && index === top.length - 1)}
        </div>
      ))}
      {solved ? <LinkLine label={label(top.at(-1)!, bottom[0])} /> : <LinkLine label="?" unresolved />}
      {bottom.map((player, index) => (
        <div key={player}>
          {index > 0 && <LinkLine label={label(bottom[index - 1], player)} />}
          {row(player, index === bottom.length - 1, index === 0 && index < bottom.length - 1)}
        </div>
      ))}
    </div>
  )
}

export function KopruGame() {
  const { daily, error } = useDailyPuzzle("kopru")
  const { teams, error: teamsError } = useTeams()
  const storageKey = daily ? `kopru:${daily.dateKey}:${kopruPuzzleId(daily.puzzle)}` : null
  const { state, setState, ready } = useStoredState<KopruState>(storageKey, kopruInitialState)
  const [message, setMessage] = useState<string | null>(null)
  const announce = useAnnounce()

  const puzzle = daily?.puzzle
  const paths = useMemo(() => puzzle && teams ? kopruRoutes(teams, puzzle.a.id, puzzle.b.id) : [], [puzzle, teams])
  const shortest = paths[0]?.length ?? puzzle?.route.length
  const finished = Boolean(puzzle && teams && ready && kopruFinished(puzzle, state, teams))
  const resultShareRef = useCompletionFocus(Boolean(puzzle && teams && ready), finished)
  const restoreFocus = useFocusReturn()
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const benchRefs = useRef<Map<number, HTMLButtonElement | null>>(new Map())

  const guess = (player: PlayerOption) => {
    if (!puzzle || !teams) return
    const outcome = kopruGuess(puzzle, state, teams, { player: player.id, name: player.name })
    const nextMessage =
      outcome.result === "duplicate"
        ? "Bu oyuncu zaten kullanıldı."
        : outcome.result === "bench"
          ? `${player.name} yedeğe alındı. Aynı takımda ve aynı sezonda iki oyuncunun da en az ${KOPRU_MIN_APPS} maçı olmalı.`
          : null
    setState(outcome.state)
    if (nextMessage && nextMessage === message) {
      announce(nextMessage, "assertive")
    }
    setMessage(nextMessage)
  }

  const fromBench = (player: number, name: string) => {
    if (!puzzle || !teams) return
    const currentBench = kopruBench(puzzle, state, teams)
    const currentIndex = currentBench.findIndex((entry) => entry.player === player)
    const next = kopruFromBench(puzzle, state, teams, player)
    if (next) {
      setState(next)
      if (!kopruFinished(puzzle, next, teams)) {
        const remainingBench = kopruBench(puzzle, next, teams)
        const nextBenchPlayer =
          remainingBench.length > 0
            ? remainingBench[Math.min(Math.max(currentIndex, 0), remainingBench.length - 1)]?.player
            : null
        restoreFocus(() => {
          const nextButton = nextBenchPlayer != null ? benchRefs.current.get(nextBenchPlayer) : null
          return isFocusableElement(nextButton) ? nextButton : searchInputRef.current
        })
      }
    }
    const nextMessage = next ? null : `${name} için aynı takımda ve aynı sezonda ${KOPRU_MIN_APPS} maç şartını karşılayan bir bağlantı yok.`
    if (nextMessage && nextMessage === message) {
      announce(nextMessage, "assertive")
    }
    setMessage(nextMessage)
  }

  const toBench = (player: number) => {
    if (!puzzle || !teams) return
    setState(kopruToBench(puzzle, state, teams, player))
    setMessage(null)
    restoreFocus(() => {
      const benchButton = benchRefs.current.get(player)
      return isFocusableElement(benchButton) ? benchButton : searchInputRef.current
    })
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
            <Chain
              puzzle={puzzle}
              chains={kopruChains(puzzle, state, teams)}
              names={
                new Map([
                  [puzzle.a.id, puzzle.a.name],
                  [puzzle.b.id, puzzle.b.name],
                  ...state.guesses.map((entry): [number, string] => [entry.player, entry.name]),
                ])
              }
              teams={teams}
              solved={kopruSolved(puzzle, state, teams)}
              onBench={finished ? null : toBench}
            />
          </div>

          <div className="flex justify-between text-sm text-slate-300">
            <span>
              En kısa: <span className="font-bold text-white">{shortest} ara oyuncu</span>
            </span>
            {finished ? (
              <GameScore score={kopruScore(puzzle, state, teams)} max={KOPRU_GUESSES} />
            ) : (
              <span>
                Kalan hak: <span className="font-bold text-white">{KOPRU_GUESSES - kopruMisses(puzzle, state, teams)}</span>
              </span>
            )}
          </div>

          {!finished && kopruMisses(puzzle, state, teams) < KOPRU_GUESSES && (
            <PlayerSearch onSelect={guess} hints="years" inputRef={searchInputRef} />
          )}
          <StatusMessage as="p" variant="alert" className="text-sm text-amber-300 text-center">
            {!finished ? message : null}
          </StatusMessage>

          {kopruBench(puzzle, state, teams).length > 0 && (
            <div className="flex flex-col gap-1.5">
              <div className="text-xs text-slate-400">Yedekler</div>
              <div className="flex flex-wrap gap-1.5">
                {kopruBench(puzzle, state, teams).map((entry) => (
                  <button
                    key={entry.player}
                    ref={(el) => {
                      if (el) benchRefs.current.set(entry.player, el)
                      else benchRefs.current.delete(entry.player)
                    }}
                    type="button"
                    disabled={finished}
                    onClick={() => fromBench(entry.player, entry.name)}
                    className="rounded-lg border border-white/10 bg-slate-800/80 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-700/80 disabled:opacity-60"
                  >
                    {entry.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {!finished && state.guesses.length > 0 && (
            <Button onClick={() => setState(kopruGiveUp(state))} className="bg-slate-700 hover:bg-slate-600 text-white rounded-xl">
              Pes et
            </Button>
          )}

          {finished && (
            <>
              <AllRoutes puzzle={puzzle} teams={teams} paths={paths} />
              <ResultPanel
                game="kopru"
                dateKey={daily.dateKey}
                score={kopruScore(puzzle, state, teams)}
                shareText={kopruShareText(puzzle, state, teams, daily.number, `${SHARE_ORIGIN}${NEW_GAMES.kopru.path}`, shortest)}
                shareButtonRef={resultShareRef}
              />
            </>
          )}
        </>
      )}
    </GameShell>
  )
}
