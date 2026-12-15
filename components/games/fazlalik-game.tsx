"use client"

import { STATS_LABEL } from "@/lib/games/season"
import { useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { GameScore } from "@/components/ui/game-score"
import { RoundProgressBar } from "@/components/ui/round-progress-bar"
import { StatusGlyph, StatusIndicator } from "@/components/ui/status-indicator"
import { useAnnounce } from "@/components/live-announcer"
import { GameShell } from "@/components/games/game-shell"
import { ResultPanel } from "@/components/games/result-panel"
import { useDailyPuzzle, useStoredState } from "@/lib/games/client"
import { useFocusReturn } from "@/lib/games/use-focus-return"
import {
  type FazlalikState,
  fazlalikFinished,
  fazlalikInitialState,
  fazlalikPick,
  fazlalikPuzzleId,
  fazlalikScore,
  fazlalikSeasonLabel,
  fazlalikSeasons,
  fazlalikShareText,
} from "@/lib/games/fazlalik"
import { NEW_GAMES, SHARE_ORIGIN } from "@/lib/games/meta"
import type { FazlalikRound } from "@/lib/games/types"

const RULES = [
  "Her turda dört oyuncudan üçü aynı sezon aynı kulüpte oynadı. Fazlalık olanı seç.",
  "Üçü o sezon kulüpte en az 15 Süper Lig maçına çıktı. Fazlalık o kulüpte hiç Süper Lig maçına çıkmadı.",
  `Sezonlar 2000/01–${STATS_LABEL} arasından seçilir.`,
  "5 tur var.",
]

// The trio's club and seasons, then where the odd one was that season.
function Reveal({ round }: { round: FazlalikRound }) {
  const odd = round.players.find((player) => player.id === round.odd)
  return (
    <div className="flex flex-col gap-0.5">
      <div>
        <span className="font-bold text-white">{round.club.name}</span>{" "}
        <span className="text-slate-300">{fazlalikSeasons(round.seasons)}</span>
      </div>
      <div className="text-slate-300">
        Fazlalık: <span className="font-bold text-white">{odd?.name}</span> · {round.oddClub.name}{" "}
        {fazlalikSeasonLabel(round.season)}
      </div>
    </div>
  )
}

export function FazlalikGame() {
  const { daily, error } = useDailyPuzzle("fazlalik")
  const storageKey = daily ? `fazlalik:${daily.dateKey}:${fazlalikPuzzleId(daily.puzzle)}` : null
  const { state, setState, ready } = useStoredState<FazlalikState>(storageKey, fazlalikInitialState)
  const [showing, setShowing] = useState<number | null>(null)
  const announce = useAnnounce()
  const firstOptionRef = useRef<HTMLButtonElement | null>(null)
  const nextButtonRef = useRef<HTMLButtonElement | null>(null)
  const resultShareRef = useRef<HTMLButtonElement | null>(null)
  const restoreFocus = useFocusReturn()

  const puzzle = daily?.puzzle
  const finished = Boolean(puzzle && ready && fazlalikFinished(puzzle, state))
  const score = puzzle ? fazlalikScore(puzzle, state) : 0
  const current = showing ?? state.picks.length
  const round = puzzle?.rounds[current]

  const pick = (player: number) => {
    if (!puzzle || showing !== null) return
    const roundIndex = state.picks.length
    const currentRound = puzzle.rounds[roundIndex]
    setShowing(roundIndex)
    setState(fazlalikPick(puzzle, state, player))
    restoreFocus(() => nextButtonRef.current)
    if (currentRound) {
      const isCorrect = player === currentRound.odd
      const odd = currentRound.players.find((entry) => entry.id === currentRound.odd)
      announce(
        `${isCorrect ? "Doğru" : "Yanlış"}. ${currentRound.club.name} ${fazlalikSeasons(currentRound.seasons)}. Fazlalık: ${odd?.name ?? ""}, ${currentRound.oddClub.name} ${fazlalikSeasonLabel(currentRound.season)}.`,
        "polite"
      )
    }
  }

  return (
    <GameShell game="fazlalik" number={daily?.number} rules={RULES} finished={finished} error={error} loading={!daily || !ready}>
      {puzzle && (
        <>
          <div className="flex items-center gap-3">
            <RoundProgressBar
              className="min-w-0 flex-1 gap-1 sm:gap-1.5"
              currentIndex={finished ? undefined : current}
              items={puzzle.rounds.map((entry, index) => {
                const value = state.picks[index]
                return {
                  id: index,
                  status: value === undefined ? "pending" : value === entry.odd ? "correct" : "wrong",
                }
              })}
            />
            <GameScore score={score} max={puzzle.rounds.length} />
          </div>

          {(!finished || showing !== null) && round && (
            <>
              <div className="text-center">
                <div className="text-xs text-slate-400">
                  {current + 1}/{puzzle.rounds.length}
                </div>
                <div className="text-base font-bold">Hangisi fazlalık?</div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {round.players.map((player, index) => {
                  const picked = state.picks[current] === player.id
                  const isOdd = player.id === round.odd
                  const tone =
                    showing === null
                      ? "bg-slate-800/70 border-white/15 hover:bg-slate-700/70"
                      : isOdd
                        ? "bg-emerald-600/60 border-2 border-solid border-emerald-300"
                        : picked
                          ? "bg-red-700/50 border-2 border-solid border-red-300"
                          : "bg-orange-900/30 border-orange-400/20"
                  return (
                    <button
                      key={player.id}
                      ref={index === 0 ? firstOptionRef : undefined}
                      type="button"
                      disabled={showing !== null}
                      onClick={() => pick(player.id)}
                      className={`min-h-[5.5rem] rounded-2xl border p-3 flex flex-col items-center justify-center gap-1.5 text-center font-bold leading-tight shadow-md shadow-black/20 transition-all active:scale-[0.98] ${tone}`}
                    >
                      {showing !== null && isOdd && <StatusIndicator status="correct" label="Doğru" variant="pill" size="xs" />}
                      {showing !== null && !isOdd && picked && <StatusIndicator status="wrong" label="Yanlış" variant="pill" size="xs" />}
                      <span className="w-full break-words">{player.name}</span>
                    </button>
                  )
                })}
              </div>
              {showing !== null && (
                <>
                  <div className="glass rounded-2xl px-4 py-3 text-sm">
                    <div className={`mb-1 flex items-center gap-1.5 font-bold ${state.picks[current] === round.odd ? "text-emerald-400" : "text-red-400"}`}>
                      <StatusGlyph
                        status={state.picks[current] === round.odd ? "correct" : "wrong"}
                        size="md"
                        className="text-current"
                      />
                      <span>{state.picks[current] === round.odd ? "+1 puan" : "0 puan"}</span>
                    </div>
                    <Reveal round={round} />
                  </div>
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
                </>
              )}
            </>
          )}

          {finished && showing === null && daily && (
            <>
              <ul className="flex flex-col gap-1.5">
                {puzzle.rounds.map((entry, index) => {
                  const ok = state.picks[index] === entry.odd
                  return (
                    <li
                      key={index}
                      className={`rounded-xl border px-3 py-2 text-xs ${
                        ok
                          ? "bg-emerald-900/40 border-solid border-emerald-400/50"
                          : "bg-red-900/30 border-solid border-red-400/50"
                      }`}
                    >
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <span className="text-slate-300">
                          {entry.players
                            .filter((player) => player.id !== entry.odd)
                            .map((player) => player.name)
                            .join(" · ")}
                        </span>
                        <StatusIndicator status={ok ? "correct" : "wrong"} label={ok ? "+1 puan" : "0 puan"} variant="pill" size="xs" className="shrink-0" />
                      </div>
                      <Reveal round={entry} />
                    </li>
                  )
                })}
              </ul>
              <ResultPanel
                game="fazlalik"
                dateKey={daily.dateKey}
                score={score}
                shareText={fazlalikShareText(puzzle, state, daily.number, `${SHARE_ORIGIN}${NEW_GAMES.fazlalik.path}`)}
                shareButtonRef={resultShareRef}
              />
            </>
          )}
        </>
      )}
    </GameShell>
  )
}
