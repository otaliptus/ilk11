"use client"

import { Button } from "@/components/ui/button"
import { GameShell } from "@/components/games/game-shell"
import { ResultPanel } from "@/components/games/result-panel"
import { useDailyPuzzle, useStoredState } from "@/lib/games/client"
import {
  HAFTA_PICKS,
  type HaftaState,
  haftaCanSubmit,
  haftaDates,
  haftaFinished,
  haftaInitialState,
  haftaKey,
  haftaPick,
  haftaPicks,
  haftaResult,
  haftaScore,
  haftaSeasonLabel,
  haftaShareText,
  haftaSubmit,
} from "@/lib/games/hafta"
import { NEW_GAMES, SHARE_ORIGIN } from "@/lib/games/meta"
import type { HaftaTeam } from "@/lib/games/types"

const RULES = [
  "Geçmiş bir Süper Lig haftasının her maçı için 1 (ev sahibi kazanır), X (berabere) veya 2 (deplasman kazanır) seç.",
  "Takımın yanındaki sayı, o haftaya girerken ligdeki sırası. Sıra puan, averaj ve atılan gole göre; eşit takımlar aynı sırada.",
  "Hepsini seçip Kontrol et'e bas. Her doğru tahmin 1 puan.",
  "Haftalar 2000/01'den bu yana seçilir.",
]

function Team({ team, goals }: { team: HaftaTeam; goals?: number }) {
  return (
    <div className="flex items-center gap-2 min-w-0">
      <span className="w-6 flex-shrink-0 text-right font-mono text-xs text-slate-400">{team.pos ? `${team.pos}.` : ""}</span>
      <span className="flex-1 min-w-0 truncate font-semibold text-white">{team.name}</span>
      {goals !== undefined && <span className="w-5 flex-shrink-0 text-center font-mono font-bold">{goals}</span>}
    </div>
  )
}

export function HaftaGame() {
  const { daily, error } = useDailyPuzzle("hafta")
  const storageKey = daily ? `hafta:${daily.dateKey}:${haftaKey(daily.puzzle)}` : null
  const { state, setState, ready } = useStoredState<HaftaState>(storageKey, haftaInitialState)

  const puzzle = daily?.puzzle
  const finished = Boolean(puzzle && ready && haftaFinished(puzzle, state))
  const picks = puzzle ? haftaPicks(puzzle, state) : []

  return (
    <GameShell game="hafta" number={daily?.number} rules={RULES} finished={finished} error={error} loading={!daily || !ready}>
      {puzzle && daily && (
        <>
          <div className="text-center">
            <div className="text-xs text-slate-400">Süper Lig {haftaSeasonLabel(puzzle.season)}</div>
            <div className="font-mono text-2xl font-extrabold">{puzzle.round}. Hafta</div>
            <div className="text-xs text-slate-300">{haftaDates(puzzle)}</div>
          </div>

          <ul className="flex flex-col gap-1.5">
            {puzzle.matches.map((match, index) => {
              const result = haftaResult(match)
              const pick = picks[index]
              const tone = !finished
                ? "bg-slate-800/70 border-white/10"
                : pick === result
                  ? "bg-emerald-900/40 border-emerald-400/40"
                  : "bg-red-900/30 border-red-400/30"
              return (
                <li key={`${match.home.id}-${match.away.id}`} className={`flex items-center gap-2 rounded-xl border px-2 py-1.5 text-sm ${tone}`}>
                  <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                    <Team team={match.home} goals={finished ? match.hg : undefined} />
                    <Team team={match.away} goals={finished ? match.ag : undefined} />
                  </div>
                  <div className="flex flex-shrink-0 gap-1">
                    {HAFTA_PICKS.map((option) => {
                      const picked = pick === option
                      const look = !finished
                        ? picked
                          ? "bg-slate-100 text-slate-900 border-white"
                          : "bg-slate-900/60 text-slate-200 border-white/15 hover:bg-slate-700/70"
                        : picked
                          ? option === result
                            ? "bg-emerald-600 text-white border-emerald-300"
                            : "bg-red-600/80 text-white border-red-300"
                          : option === result
                            ? "bg-transparent text-emerald-300 border-emerald-400"
                            : "bg-transparent text-slate-500 border-white/10"
                      return (
                        <button
                          key={option}
                          type="button"
                          disabled={finished}
                          onClick={() => setState(haftaPick(puzzle, state, index, option))}
                          aria-label={`${match.home.name} - ${match.away.name}: ${option}`}
                          aria-pressed={picked}
                          className={`h-10 w-10 rounded-lg border font-mono text-base font-bold transition-colors ${look}`}
                        >
                          {option}
                        </button>
                      )
                    })}
                  </div>
                </li>
              )
            })}
          </ul>

          {!finished && (
            <div className="flex items-center justify-between gap-3">
              <div className="text-sm text-slate-300">
                Seçilen:{" "}
                <span className="font-bold text-white">
                  {picks.filter(Boolean).length}/{puzzle.matches.length}
                </span>
              </div>
              <Button
                onClick={() => setState(haftaSubmit(puzzle, state))}
                disabled={!haftaCanSubmit(puzzle, state)}
                className="bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl disabled:opacity-50"
              >
                Kontrol et
              </Button>
            </div>
          )}

          {finished && (
            <ResultPanel
              game="hafta"
              dateKey={daily.dateKey}
              score={haftaScore(puzzle, state)}
              shareText={haftaShareText(puzzle, state, daily.number, `${SHARE_ORIGIN}${NEW_GAMES.hafta.path}`)}
            />
          )}
        </>
      )}
    </GameShell>
  )
}
