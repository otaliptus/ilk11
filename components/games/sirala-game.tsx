"use client"

import { useState } from "react"
import { Button } from "@/components/ui/button"
import { GameShell } from "@/components/games/game-shell"
import { ResultPanel } from "@/components/games/result-panel"
import { useDailyPuzzle, useStoredState } from "@/lib/games/client"
import { NEW_GAMES, SHARE_ORIGIN } from "@/lib/games/meta"
import {
  SIRALA_TRIES,
  type SiralaState,
  siralaAnswer,
  siralaCanSubmit,
  siralaFinished,
  siralaInitialState,
  siralaLocked,
  siralaOrder,
  siralaPuzzleId,
  siralaScore,
  siralaSeasonLabel,
  siralaShareText,
  siralaSubmit,
  siralaSwap,
} from "@/lib/games/sirala"

const RULES = [
  "Beş takımı sezonu bitirdikleri sıraya diz: en üstte en iyi bitiren.",
  "İki takıma sırayla dokunarak yerlerini değiştir, sonra Kontrol et'e bas.",
  `Doğru yerdeki takımlar yeşil olur ve kilitlenir. ${SIRALA_TRIES} hakkın var.`,
  "Sezonlar 2000/01'den bu yana seçilir. Takımlar arasında en az 3 puan fark var.",
]

export function SiralaGame() {
  const { daily, error } = useDailyPuzzle("sirala")
  const storageKey = daily ? `sirala:${daily.dateKey}:${siralaPuzzleId(daily.puzzle)}` : null
  const { state, setState, ready } = useStoredState<SiralaState>(storageKey, siralaInitialState)
  const [selected, setSelected] = useState<number | null>(null)

  const puzzle = daily?.puzzle
  const finished = Boolean(puzzle && ready && siralaFinished(puzzle, state))

  const tap = (index: number) => {
    if (!puzzle || finished || siralaLocked(puzzle, state)[index]) return
    if (selected === null) {
      setSelected(index)
      return
    }
    if (selected !== index) setState(siralaSwap(puzzle, state, selected, index))
    setSelected(null)
  }

  const submit = () => {
    if (!puzzle) return
    setSelected(null)
    setState(siralaSubmit(puzzle, state))
  }

  return (
    <GameShell game="sirala" number={daily?.number} rules={RULES} finished={finished} error={error} loading={!daily || !ready}>
      {puzzle && daily && (
        <>
          <div className="text-center">
            <div className="text-xs text-slate-400">Süper Lig</div>
            <div className="font-mono text-2xl font-extrabold">{siralaSeasonLabel(puzzle.season)}</div>
          </div>

          <ol className="flex flex-col gap-2">
            {(finished ? siralaAnswer(puzzle) : siralaOrder(puzzle, state)).map((id, index) => {
              const club = puzzle.clubs.find((entry) => entry.id === id)!
              const locked = siralaLocked(puzzle, state)[index]
              const missed = finished && !locked
              const tone = locked
                ? "bg-emerald-600/40 border-emerald-400/50"
                : missed
                  ? "bg-red-700/30 border-red-400/30"
                  : selected === index
                    ? "bg-lime-700/40 border-lime-300"
                    : "bg-slate-800/70 border-white/10 hover:bg-slate-700/70"
              return (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => tap(index)}
                    disabled={finished || locked}
                    className={`w-full flex items-center gap-3 rounded-xl border px-3 py-3 text-left transition-colors ${tone}`}
                  >
                    <span className="w-5 font-mono text-sm text-slate-400">{index + 1}</span>
                    <span className="flex-1 min-w-0 truncate font-bold text-white">{club.name}</span>
                    {finished ? (
                      <span className="flex-shrink-0 text-xs text-slate-200">
                        {club.pos}. · {club.pts} puan
                      </span>
                    ) : (
                      locked && <span className="font-bold">✓</span>
                    )}
                  </button>
                </li>
              )
            })}
          </ol>

          {!finished && (
            <div className="flex items-center justify-between gap-3">
              <div className="text-sm text-slate-300">
                Kalan hak: <span className="font-bold text-white">{SIRALA_TRIES - state.tries.length}</span>
              </div>
              <Button
                onClick={submit}
                disabled={!siralaCanSubmit(puzzle, state)}
                className="bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl disabled:opacity-50"
              >
                Kontrol et
              </Button>
            </div>
          )}

          {finished && (
            <ResultPanel
              game="sirala"
              dateKey={daily.dateKey}
              score={siralaScore(puzzle, state)}
              shareText={siralaShareText(puzzle, state, daily.number, `${SHARE_ORIGIN}${NEW_GAMES.sirala.path}`)}
            />
          )}
        </>
      )}
    </GameShell>
  )
}
