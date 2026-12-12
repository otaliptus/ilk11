"use client"

import { type Ref, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { RoundProgressBar } from "@/components/ui/round-progress-bar"
import { StatusIndicator } from "@/components/ui/status-indicator"
import { useAnnounce } from "@/components/live-announcer"
import { GameShell } from "@/components/games/game-shell"
import { ResultPanel } from "@/components/games/result-panel"
import { useDailyPuzzle, useStoredState } from "@/lib/games/client"
import { useFocusReturn } from "@/lib/games/use-focus-return"
import {
  type HangisiSideKey,
  type HangisiState,
  hangisiAnswer,
  hangisiFinished,
  hangisiInitialState,
  hangisiPick,
  hangisiPuzzleId,
  hangisiScore,
  hangisiShareText,
} from "@/lib/games/hangisi"
import { NEW_GAMES, SHARE_ORIGIN } from "@/lib/games/meta"
import type { HangisiRound } from "@/lib/games/types"

const RULES = [
  "Her turda iki oyuncudan sayısı daha fazla olanı seç.",
  "Kariyer toplamları 1985/86'dan itibaren oynanan Süper Lig maçlarını kapsar. Sezon belirtilmişse yalnızca o sezon sayılır.",
  "10 tur var.",
]

function SideButton({
  round,
  side,
  picked,
  reveal,
  onPick,
  buttonRef,
}: {
  round: HangisiRound
  side: HangisiSideKey
  picked?: HangisiSideKey
  reveal: boolean
  onPick: (side: HangisiSideKey) => void
  buttonRef?: Ref<HTMLButtonElement>
}) {
  const data = round[side]
  const correct = hangisiAnswer(round) === side
  const tone = !reveal
    ? "bg-slate-800/70 border-white/15 hover:bg-slate-700/70"
    : correct
      ? "bg-emerald-600/60 border-2 border-solid border-emerald-300"
      : picked === side
        ? "bg-red-700/50 border-2 border-dashed border-red-300"
        : "bg-slate-800/50 border-white/10"
  return (
    <button
      ref={buttonRef}
      type="button"
      disabled={reveal}
      onClick={() => onPick(side)}
      className={`flex-1 rounded-2xl border p-4 flex flex-col items-center justify-center gap-1.5 text-center min-h-[9rem] transition-colors ${tone}`}
    >
      {reveal && correct && <StatusIndicator status="correct" label="Doğru" variant="pill" />}
      {reveal && !correct && picked === side && <StatusIndicator status="wrong" label="Yanlış" variant="pill" />}
      <span className="font-bold text-base leading-tight">{data.name}</span>
      {data.detail && <span className="text-[11px] text-slate-300 leading-tight">{data.detail}</span>}
      {reveal && <span className="mt-1 font-mono text-2xl font-extrabold">{data.value}</span>}
    </button>
  )
}

export function HangisiGame() {
  const { daily, error } = useDailyPuzzle("hangisi")
  const storageKey = daily ? `hangisi:${daily.dateKey}:${hangisiPuzzleId(daily.puzzle)}` : null
  const { state, setState, ready } = useStoredState<HangisiState>(storageKey, hangisiInitialState)
  const [showing, setShowing] = useState<number | null>(null)
  const announce = useAnnounce()
  const firstOptionRef = useRef<HTMLButtonElement | null>(null)
  const nextButtonRef = useRef<HTMLButtonElement | null>(null)
  const resultShareRef = useRef<HTMLButtonElement | null>(null)
  const restoreFocus = useFocusReturn()

  const puzzle = daily?.puzzle
  const finished = Boolean(puzzle && ready && hangisiFinished(puzzle, state))
  const current = showing ?? state.picks.length

  const pick = (side: HangisiSideKey) => {
    if (!puzzle || showing !== null) return
    const roundIndex = state.picks.length
    const round = puzzle.rounds[roundIndex]
    setShowing(roundIndex)
    setState(hangisiPick(puzzle, state, side))
    restoreFocus(() => nextButtonRef.current)
    if (round) {
      const isCorrect = side === hangisiAnswer(round)
      announce(
        `${isCorrect ? "Doğru" : "Yanlış"}. ${round.a.name}: ${round.a.value}, ${round.b.name}: ${round.b.value}.`,
        "polite"
      )
    }
  }

  return (
    <GameShell game="hangisi" number={daily?.number} rules={RULES} finished={finished} error={error} loading={!daily || !ready}>
      {puzzle && (
        <>
          <RoundProgressBar
            currentIndex={finished ? undefined : current}
            items={puzzle.rounds.map((round, index) => {
              const value = state.picks[index]
              return {
                id: index,
                status: value === undefined ? "pending" : value === hangisiAnswer(round) ? "correct" : "wrong",
              }
            })}
          />

          {(!finished || showing !== null) && puzzle.rounds[current] && (
            <>
              <div className="text-center">
                <div className="text-xs text-slate-400">
                  {current + 1}/{puzzle.rounds.length}
                </div>
                <div className="text-base font-bold">{puzzle.rounds[current].metric}</div>
                <div className="text-sm text-slate-300">Hangisi daha fazla?</div>
              </div>
              <div className="flex gap-2">
                {(["a", "b"] as const).map((side) => (
                  <SideButton
                    key={side}
                    round={puzzle.rounds[current]}
                    side={side}
                    picked={state.picks[current]}
                    reveal={showing !== null}
                    onPick={pick}
                    buttonRef={side === "a" ? firstOptionRef : undefined}
                  />
                ))}
              </div>
              {showing !== null && (
                <Button
                  ref={nextButtonRef}
                  onClick={() => {
                    setShowing(null)
                    restoreFocus(() => (finished ? resultShareRef.current : firstOptionRef.current))
                  }}
                  className="rounded-xl"
                >
                  {finished ? "Sonuç" : "Sonraki"}
                </Button>
              )}
            </>
          )}

          {finished && showing === null && daily && (
            <>
              <ul className="flex flex-col gap-1.5">
                {puzzle.rounds.map((round, index) => {
                  const ok = state.picks[index] === hangisiAnswer(round)
                  return (
                    <li
                      key={index}
                      className={`rounded-xl border px-3 py-2 text-xs ${
                        ok
                          ? "bg-emerald-900/40 border-solid border-emerald-400/50"
                          : "bg-red-900/30 border-dashed border-red-400/50"
                      }`}
                    >
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <span className="text-slate-300">{round.metric}</span>
                        <StatusIndicator status={ok ? "correct" : "wrong"} label={ok ? "Doğru" : "Yanlış"} variant="pill" size="xs" />
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="truncate">
                          {round.a.name} <span className="font-bold">{round.a.value}</span>
                        </span>
                        <span className="truncate text-right">
                          <span className="font-bold">{round.b.value}</span> {round.b.name}
                        </span>
                      </div>
                    </li>
                  )
                })}
              </ul>
              <ResultPanel
                game="hangisi"
                dateKey={daily.dateKey}
                score={hangisiScore(puzzle, state)}
                shareText={hangisiShareText(puzzle, state, daily.number, `${SHARE_ORIGIN}${NEW_GAMES.hangisi.path}`)}
                shareButtonRef={resultShareRef}
              />
            </>
          )}
        </>
      )}
    </GameShell>
  )
}
