"use client"

import { useState } from "react"
import { GameShell } from "@/components/games/game-shell"
import { Button } from "@/components/ui/button"
import { GameOutcomeBanner } from "@/components/ui/game-outcome-banner"
import { StatusMessage } from "@/components/ui/status-message"
import { useAnnounce } from "@/components/live-announcer"
import { PlayerSearch } from "@/components/games/player-search"
import { ResultPanel } from "@/components/games/result-panel"
import { type PlayerOption, useDailyPuzzle, useStoredState } from "@/lib/games/client"
import { useCompletionFocus } from "@/lib/games/use-focus-return"
import {
  KARIYER_GUESSES,
  type KariyerState,
  kariyerFinished,
  kariyerGiveUp,
  kariyerGuess,
  kariyerInitialState,
  kariyerPuzzleId,
  kariyerRevealed,
  kariyerScore,
  kariyerShareText,
  kariyerSolved,
} from "@/lib/games/kariyer"
import { formatScore, NEW_GAMES, SHARE_ORIGIN } from "@/lib/games/meta"

const RULES = [
  "1985/86'dan itibaren kaydedilen Süper Lig maçlarına bakarak oyuncuyu bul.",
  "Her yanlış tahminde yeni bir ipucu açılır: önce sıradaki kulüp, sonra mevki ve uyruk.",
  "Süper Lig maçına çıkmadığı sezonların nedeni biliniyorsa gösterilir.",
  `${KARIYER_GUESSES} hakkın var.`,
]

export function KariyerGame() {
  const { daily, error } = useDailyPuzzle("kariyer")
  const storageKey = daily ? `kariyer:${daily.dateKey}:${kariyerPuzzleId(daily.puzzle)}` : null
  const { state, setState, ready } = useStoredState<KariyerState>(storageKey, kariyerInitialState)
  const [message, setMessage] = useState<string | null>(null)
  const announce = useAnnounce()

  const puzzle = daily?.puzzle
  const finished = Boolean(puzzle && ready && kariyerFinished(puzzle, state))
  const score = puzzle && finished ? kariyerScore(puzzle, state) : 0
  const resultShareRef = useCompletionFocus(Boolean(puzzle && ready), finished)
  const revealed = puzzle ? kariyerRevealed(puzzle, state) : 0

  const guess = (player: PlayerOption) => {
    if (!puzzle) return
    const outcome = kariyerGuess(puzzle, state, { player: player.id, name: player.name })
    const nextMessage = outcome.result === "duplicate" ? "Bu oyuncuyu zaten denedin." : null
    setState(outcome.state)
    if (nextMessage && nextMessage === message) {
      announce(nextMessage, "assertive")
    }
    setMessage(nextMessage)
    if (outcome.result !== "duplicate") {
      if (kariyerFinished(puzzle, outcome.state)) {
        if (kariyerSolved(puzzle, outcome.state)) {
          announce(`Kazandın. ${puzzle.name}.`, "polite")
        } else {
          announce(`Kaybettin. Doğru cevap: ${puzzle.name}.`, "polite")
        }
      } else {
        const remaining = KARIYER_GUESSES - outcome.state.guesses.length
        announce(`Yanlış tahmin: ${player.name}. Kalan hak: ${remaining}.`, "polite")
      }
    }
  }

  return (
    <GameShell game="kariyer" number={daily?.number} rules={RULES} finished={finished} error={error} loading={!daily || !ready}>
      {puzzle && (
        <>
          <ol aria-label="Kariyer ipuçları" className="glass rounded-2xl overflow-hidden">
            {[
              ...puzzle.rows.map((row, index) => ({ from: row.from, row, index })),
              ...(puzzle.gaps ?? []).map((gap) => ({ from: gap.from, gap })),
            ]
              .sort((a, b) => a.from - b.from)
              .map((item, position) => (
                <li
                  key={"row" in item ? `${item.from}-${item.row.club}` : `gap-${item.from}`}
                  className={`flex items-center gap-2 px-3 py-2.5 sm:gap-3 ${position > 0 ? "border-t border-white/5" : ""}`}
                >
                  {"row" in item ? (
                    <>
                      <span className="w-[4.25rem] shrink-0 font-mono sm:w-[5.5rem] text-xs text-slate-400">
                        {item.row.from}–{item.row.to}
                      </span>
                      {item.index < revealed ? (
                        <>
                          <span className="min-w-0 flex-1 break-words text-sm font-bold text-white sm:text-base">{item.row.club}</span>
                          <span className="text-xs text-slate-300 flex-shrink-0">
                            {item.row.apps} maç · {item.row.goals} gol
                          </span>
                        </>
                      ) : (
                        <span className="flex-1 h-4 rounded bg-slate-700/60"><span className="sr-only">İpucu henüz açılmadı</span></span>
                      )}
                    </>
                  ) : (
                    <>
                      <span className="w-[4.25rem] shrink-0 font-mono sm:w-[5.5rem] text-xs text-muted-foreground">
                        {item.gap.from}–{item.gap.to}
                      </span>
                      <span className="flex-1 text-sm italic text-slate-400">{item.gap.reason}</span>
                    </>
                  )}
                </li>
              ))}
          </ol>

          <div className="grid grid-cols-2 gap-2 text-sm">
            <div className="glass-light rounded-xl px-3 py-2">
              <div className="text-[11px] text-slate-400">Mevki</div>
              <div className="font-bold">{revealed > puzzle.rows.length ? puzzle.position : "?"}</div>
            </div>
            <div className="glass-light rounded-xl px-3 py-2">
              <div className="text-[11px] text-slate-400">Uyruk</div>
              <div className="font-bold">{revealed > puzzle.rows.length + 1 ? puzzle.nationality : "?"}</div>
            </div>
          </div>

          {finished ? (
            <GameOutcomeBanner
              outcome={kariyerSolved(puzzle, state) ? "win" : "loss"}
              badgeLabel={`${kariyerSolved(puzzle, state) ? "Bildin" : "Bilemedin"} · ${formatScore("kariyer", score)}`}
              answer={puzzle.name}
            />
          ) : (
            <>
              <div className="text-sm text-slate-300">
                Kalan hak: <span className="font-bold text-white">{KARIYER_GUESSES - state.guesses.length}</span>
              </div>
              <PlayerSearch onSelect={guess} hints="years" />
            </>
          )}
          <StatusMessage as="p" variant="alert" className="text-sm text-amber-300 text-center">
            {!finished ? message : null}
          </StatusMessage>

          {state.guesses.length > 0 && (
            <ul aria-label="Tahminler" className="flex flex-col gap-1">
              {state.guesses.map((entry) => (
                <li
                  key={entry.player}
                  className={`rounded-lg px-3 py-1.5 text-sm ${
                    entry.player === puzzle.player ? "bg-emerald-600/40 text-emerald-100" : "bg-red-900/30 text-red-200"
                  }`}
                >
                  <span aria-hidden="true">{entry.player === puzzle.player ? "✓" : "✗"}</span>
                  <span className="sr-only">{entry.player === puzzle.player ? "Doğru" : "Yanlış"}</span> {entry.name}
                </li>
              ))}
            </ul>
          )}

          {!finished && state.guesses.length > 0 && (
            <Button
              onClick={() => {
                setState(kariyerGiveUp(state))
                setMessage(null)
                announce(`Kaybettin. Doğru cevap: ${puzzle.name}.`, "polite")
              }}
              className="bg-slate-700 hover:bg-slate-600 text-white rounded-xl"
            >
              Pes et
            </Button>
          )}

          {finished && daily && (
            <ResultPanel
              game="kariyer"
              dateKey={daily.dateKey}
              score={score}
              shareText={kariyerShareText(puzzle, state, daily.number, `${SHARE_ORIGIN}${NEW_GAMES.kariyer.path}`)}
              shareButtonRef={resultShareRef}
            />
          )}
        </>
      )}
    </GameShell>
  )
}
