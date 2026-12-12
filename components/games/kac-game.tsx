"use client"

import { type FormEvent, useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { FormField } from "@/components/ui/form-field"
import { GameShell } from "@/components/games/game-shell"
import { ResultPanel } from "@/components/games/result-panel"
import { useDailyPuzzle, useStoredState } from "@/lib/games/client"
import {
  KAC_MARKS,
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
  "Aksi yazmadıkça sayılar 2000/01 sezonundan bu yana oynanan Süper Lig maçlarını kapsar.",
  "Teknik direktör soruları tüm kulvarları ve tüm dönemleri kapsar.",
  "Bonservisler en yakın milyon €'ya yuvarlanır.",
]

const BAR_TONES = ["bg-red-500", "bg-amber-400", "bg-emerald-500"]
const CARD_TONES = ["bg-red-900/30", "bg-amber-900/30", "bg-emerald-900/40"]

export function KacGame() {
  const { daily, error } = useDailyPuzzle("kac")
  const storageKey = daily ? `kac:${daily.dateKey}:${kacPuzzleId(daily.puzzle)}` : null
  const { state, setState, ready } = useStoredState<KacState>(storageKey, kacInitialState)
  const [showing, setShowing] = useState<number | null>(null)
  const [value, setValue] = useState("")
  const [inputError, setInputError] = useState<string | null>(null)
  const unitId = useId()

  const puzzle = daily?.puzzle
  const finished = Boolean(puzzle && ready && kacFinished(puzzle, state))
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
    setShowing(state.guesses.length)
    setState(kacGuess(puzzle, state, Number(value)))
    setValue("")
  }

  return (
    <GameShell game="kac" number={daily?.number} rules={RULES} finished={finished} error={error} loading={!daily || !ready}>
      {puzzle && daily && (
        <>
          <div className="flex gap-1">
            {puzzle.questions.map((item, index) => (
              <span
                key={item.id}
                className={`h-1.5 flex-1 rounded-full ${index < marks.length ? BAR_TONES[marks[index]] : "bg-slate-700/60"}`}
              />
            ))}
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
                              : "border-white/15 focus-within:border-sky-400/60 focus-within:ring-sky-400/40"
                          }`}
                        >
                          <input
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
                            className="w-full min-w-0 bg-transparent py-2.5 font-mono text-xl text-white placeholder-slate-500 focus:outline-none"
                          />
                          <span id={unitId} className="flex-shrink-0 text-sm text-slate-400">
                            {question.unit}
                          </span>
                        </div>
                        <Button
                          type="submit"
                          disabled={value === ""}
                          className="h-auto bg-sky-600 hover:bg-sky-500 text-white rounded-xl px-5 disabled:opacity-50"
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
                    <div className="font-mono text-3xl font-extrabold">
                      {question.answer} <span className="text-base font-bold text-slate-300">{question.unit}</span>
                    </div>
                    <div className="mt-1 text-sm text-slate-300">
                      Tahminin: {state.guesses[showing]} · {KAC_MARKS[marks[showing]]} +{marks[showing]}
                    </div>
                  </div>
                  <Button autoFocus onClick={() => setShowing(null)} className="bg-sky-600 hover:bg-sky-500 text-white rounded-xl">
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
                    <div className="text-slate-300">{item.text}</div>
                    {item.detail && <div className="text-slate-400">{item.detail}</div>}
                    <div className="mt-0.5 flex justify-between gap-2">
                      <span>
                        Tahmin: <span className="font-bold">{state.guesses[index]}</span>
                      </span>
                      <span>
                        <span className="font-bold">
                          {item.answer} {item.unit}
                        </span>{" "}
                        {KAC_MARKS[marks[index]]}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
              <ResultPanel
                game="kac"
                dateKey={daily.dateKey}
                score={kacScore(puzzle, state)}
                shareText={kacShareText(puzzle, state, daily.number, `${SHARE_ORIGIN}${NEW_GAMES.kac.path}`)}
              />
            </>
          )}
        </>
      )}
    </GameShell>
  )
}
