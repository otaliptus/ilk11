"use client"

import { STATS_THROUGH } from "@/lib/games/season"
import { type FormEvent, useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { GameScore } from "@/components/ui/game-score"
import { RoundProgressBar, type RoundProgressStatus } from "@/components/ui/round-progress-bar"
import { StatusIndicator, type StatusKind, getStatusLabel } from "@/components/ui/status-indicator"
import { useCompletionFocus } from "@/lib/games/use-focus-return"
import { useAnnounce } from "@/components/live-announcer"
import { Input } from "@/components/ui/input"
import { FormField } from "@/components/ui/form-field"
import { GameShell } from "@/components/games/game-shell"
import { ResultPanel } from "@/components/games/result-panel"
import { useDailyPuzzle, useStoredState } from "@/lib/games/client"
import {
  type KacState,
  kacFinished,
  kacGuess,
  kacInitialState,
  kacMarks,
  kacPuzzleId,
  kacScore,
  kacShareText,
} from "@/lib/games/kac"
import { NEW_GAMES, SHARE_ORIGIN } from "@/lib/games/meta"

const RULES = [
  "5 soru var. Her soruda bir sayı tahmin et.",
  "Tahmin gerçek değerin %5 içindeyse (en az ±1) 🟩 2 puan, %15 içindeyse (en az ±2) 🟨 1 puan.",
  `Aksi yazmadıkça sayılar 2000/01 sezonundan ${STATS_THROUGH} tarihine kadar oynanan Süper Lig maçlarını kapsar.`,
  "Teknik direktör soruları tüm kulvarları ve tüm dönemleri kapsar.",
  "Bonservisler en yakın milyon €'ya yuvarlanır.",
]

const CARD_TONES = [
  "bg-red-900/30 border border-solid border-red-400/50",
  "bg-amber-900/30 border border-solid border-amber-300/60",
  "bg-emerald-900/40 border border-solid border-emerald-400/50",
]
const MARK_STATUS: StatusKind[] = ["wrong", "near", "correct"]
const MARK_PROGRESS: RoundProgressStatus[] = ["wrong", "near", "correct"]

export function KacGame() {
  const { daily, error } = useDailyPuzzle("kac")
  const storageKey = daily ? `kac:${daily.dateKey}:${kacPuzzleId(daily.puzzle)}` : null
  const { state, setState, ready } = useStoredState<KacState>(storageKey, kacInitialState)
  const [showing, setShowing] = useState<number | null>(null)
  const [value, setValue] = useState("")
  const [inputError, setInputError] = useState<string | null>(null)
  const announce = useAnnounce()
  const unitId = useId()

  const puzzle = daily?.puzzle
  const finished = Boolean(puzzle && ready && kacFinished(puzzle, state))
  const score = puzzle ? kacScore(puzzle, state) : 0
  const resultShareRef = useCompletionFocus(Boolean(puzzle && ready), finished && showing === null)
  const marks = puzzle ? kacMarks(puzzle, state) : []
  const current = showing ?? state.guesses.length
  const question = puzzle?.questions[current]

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!puzzle || showing !== null) return
    if (value === "") {
      setInputError("Bir sayı gir")
      return
    }
    setInputError(null)
    const roundIndex = state.guesses.length
    const guessValue = Number(value)
    const nextState = kacGuess(puzzle, state, guessValue)
    const mark = kacMarks(puzzle, nextState)[roundIndex]
    const roundQuestion = puzzle.questions[roundIndex]
    setShowing(roundIndex)
    setState(nextState)
    setValue("")
    if (roundQuestion && mark !== undefined) {
      announce(
        `${getStatusLabel(MARK_STATUS[mark])}. Cevap: ${roundQuestion.answer} ${roundQuestion.unit}. Tahminin: ${guessValue}, +${mark} puan.`,
        "polite"
      )
    }
  }

  return (
    <GameShell game="kac" number={daily?.number} rules={RULES} finished={finished} error={error} loading={!daily || !ready}>
      {puzzle && daily && (
        <>
          <div className="flex items-center gap-3">
            <RoundProgressBar
              className="min-w-0 flex-1 gap-1 sm:gap-1.5"
              currentIndex={finished ? undefined : current}
              ariaLabel="Soru ilerlemesi"
              items={puzzle.questions.map((item, index) => ({
                id: item.id,
                status: index < marks.length ? MARK_PROGRESS[marks[index]] : "pending",
                points: index < marks.length ? marks[index] : undefined,
              }))}
            />
            <GameScore score={score} max={puzzle.questions.length * 2} />
          </div>

          {(!finished || showing !== null) && question && (
            <>
              <div className="glass rounded-2xl p-4 flex flex-col gap-2 text-center">
                <div className="text-xs text-slate-400">
                  {current + 1}/{puzzle.questions.length}
                </div>
                <div className="text-base font-bold leading-snug">{question.text}</div>
                {question.detail && <div className="text-xs text-slate-300">{question.detail}</div>}
              </div>

              {showing === null ? (
                <form onSubmit={submit} className="w-full">
                  <FormField label="Tahmin" descriptionId={unitId} error={inputError}>
                    {(fieldProps) => (
                      <div className="flex gap-2">
                        <div
                          className={`flex flex-1 min-w-0 items-center gap-2 rounded-xl border bg-slate-800/70 px-3 focus-within:ring-2 transition-all ${
                            inputError
                              ? "border-red-500/70 focus-within:border-red-400 focus-within:ring-red-400/50"
                              : "border-input focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-background"
                          }`}
                        >
                          <Input
                            {...fieldProps}
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            autoComplete="off"
                            autoFocus
                            value={value}
                            onChange={(event) => {
                              setValue(event.target.value.replace(/\D/g, "").slice(0, 4))
                              if (inputError) setInputError(null)
                            }}
                            placeholder="Tahmin"
                            className="min-w-0 border-0 bg-transparent px-0 py-2.5 font-mono text-xl focus-visible:ring-0 focus-visible:ring-offset-0"
                          />
                          <span id={unitId} className="flex-shrink-0 text-sm text-slate-400">
                            {question.unit}
                          </span>
                        </div>
                        <Button
                          type="submit"
                          disabled={value === ""}
                          variant="sky"
                          className="h-auto rounded-xl px-5 disabled:opacity-50"
                        >
                          Tahmin
                        </Button>
                      </div>
                    )}
                  </FormField>
                </form>
              ) : (
                <>
                  <div className={`rounded-2xl p-4 text-center ${CARD_TONES[marks[showing]]}`}>
                    <div className="mb-1.5 flex justify-center">
                      <StatusIndicator status={MARK_STATUS[marks[showing]]} label={marks[showing] ? `+${marks[showing]} puan` : "0 puan"} variant="pill" />
                    </div>
                    <div className="font-mono text-3xl font-extrabold">
                      {question.answer} <span className="text-base font-bold text-slate-300">{question.unit}</span>
                    </div>
                    <div className="mt-1 text-sm text-slate-300">
                      Tahminin: {state.guesses[showing]}
                    </div>
                  </div>
                  <Button autoFocus variant="sky" onClick={() => setShowing(null)} className="rounded-xl">
                    {finished ? "Sonuç" : "Sonraki"}
                  </Button>
                </>
              )}
            </>
          )}

          {finished && showing === null && (
            <>
              <ul className="flex flex-col gap-1.5">
                {puzzle.questions.map((item, index) => (
                  <li key={item.id} className={`rounded-xl px-3 py-2 text-xs ${CARD_TONES[marks[index]]}`}>
                    <div className="mb-1 flex items-start justify-between gap-2">
                      <span className="text-slate-300">{item.text}</span>
                      <StatusIndicator status={MARK_STATUS[marks[index]]} label={marks[index] ? `+${marks[index]} puan` : "0 puan"} variant="pill" size="xs" className="shrink-0" />
                    </div>
                    {item.detail && <div className="text-slate-400">{item.detail}</div>}
                    <div className="mt-0.5 flex justify-between gap-2">
                      <span>
                        Tahmin: <span className="font-bold">{state.guesses[index]}</span>
                      </span>
                      <span>
                        <span className="font-bold">
                          {item.answer} {item.unit}
                        </span>
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
              <ResultPanel
                shareButtonRef={resultShareRef}
                game="kac"
                dateKey={daily.dateKey}
                score={score}
                shareText={kacShareText(puzzle, state, daily.number, `${SHARE_ORIGIN}${NEW_GAMES.kac.path}`)}
              />
            </>
          )}
        </>
      )}
    </GameShell>
  )
}
