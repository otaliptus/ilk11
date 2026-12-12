"use client"

import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { GameShell } from "@/components/games/game-shell"
import { PlayerSearch } from "@/components/games/player-search"
import { ResultPanel } from "@/components/games/result-panel"
import { type PlayerOption, useDailyPuzzle, useStoredState } from "@/lib/games/client"
import { findNextUnsolvedIndex, useFocusReturn } from "@/lib/games/use-focus-return"
import {
  ALFABE_LETTERS,
  ALFABE_SECONDS,
  type AlfabeResult,
  type AlfabeState,
  alfabeFilled,
  alfabeFinished,
  alfabeGuess,
  alfabeInitialState,
  alfabePuzzleId,
  alfabeShareText,
  alfabeSecondsLeft,
  alfabeStart,
  alfabeStop,
} from "@/lib/games/alfabe"
import { NEW_GAMES, SHARE_ORIGIN } from "@/lib/games/meta"

const RULES = [
  "Her harfe, adı ya da soyadı o harfle başlayan ve bu kulüpte Süper Lig maçına çıkmış bir oyuncu yaz.",
  "2000/01 sonrası Süper Lig'de oynamış oyuncular geçer, kariyerlerinin tamamı sayılır.",
  "İsminin her kelimesi sayılır: İrfan Can Kahveci → I, C ya da K. Tek isimli oyuncularda o isim: Alex → A.",
  "Ç, Ş, İ, Ö, Ü harfleri C, S, I, O, U sayılır.",
  `Başla'ya bastığında ${ALFABE_SECONDS} saniyen başlar. Süre bitince ya da Bitir'e basınca oyun biter.`,
]

function message(result: AlfabeResult, letter: string, club: string): string | null {
  if (result === "letter") return `Adı da soyadı da ${letter} ile başlamıyor.`
  if (result === "club") return `Bu oyuncu ${club} formasıyla Süper Lig maçına çıkmadı.`
  if (result === "duplicate") return "Bu oyuncuyu zaten kullandın."
  return null
}

export function AlfabeGame() {
  const { daily, error } = useDailyPuzzle("alfabe")
  const storageKey = daily ? `alfabe:${daily.dateKey}:${alfabePuzzleId(daily.puzzle)}` : null
  const { state, setState, ready } = useStoredState<AlfabeState>(storageKey, alfabeInitialState)
  const [selected, setSelected] = useState<number | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const letterRefs = useRef<(HTMLButtonElement | null)[]>([])
  const resultShareRef = useRef<HTMLButtonElement | null>(null)
  const restoreFocus = useFocusReturn()

  const [now, setNow] = useState(() => Date.now())
  const puzzle = daily?.puzzle
  const started = Boolean(state.startedAt)
  const finished = ready && alfabeFinished(state, now)
  const left = alfabeSecondsLeft(state, now)

  useEffect(() => {
    if (!started || finished) return
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [started, finished])

  useEffect(() => {
    if (finished && selected !== null) {
      setSelected(null)
      restoreFocus(() => resultShareRef.current)
    }
  }, [finished, selected, restoreFocus])

  const guess = (player: PlayerOption) => {
    if (!puzzle || selected === null) return
    const currentCell = selected
    const timestamp = Date.now()
    const outcome = alfabeGuess(puzzle, state, currentCell, player, timestamp)
    setState(outcome.state)
    setNotice(message(outcome.result, puzzle.letters[currentCell].letter, puzzle.club.name))
    if (outcome.result === "correct") {
      setSelected(null)
      if (alfabeFinished(outcome.state, timestamp)) {
        restoreFocus(() => resultShareRef.current)
      } else {
        const nextCell = findNextUnsolvedIndex(outcome.state.cells, currentCell)
        restoreFocus(() => (nextCell !== null ? letterRefs.current[nextCell] : resultShareRef.current))
      }
    }
  }

  const stop = () => {
    setSelected(null)
    setNotice(null)
    setState(alfabeStop(state, Date.now()))
    restoreFocus(() => resultShareRef.current)
  }

  return (
    <GameShell game="alfabe" number={daily?.number} rules={RULES} finished={finished} error={error} loading={!daily || !ready}>
      {puzzle && daily && (
        <>
          {!started && !finished ? (
            <Button
              onClick={() => {
                const start = Date.now()
                setNow(start)
                setState(alfabeStart(state, start))
              }}
              className="h-14 bg-yellow-600 hover:bg-yellow-500 text-white text-lg font-bold rounded-xl"
            >
              Başla · {ALFABE_SECONDS} saniye
            </Button>
          ) : (
            <>
              <div className="text-center text-xl font-extrabold">{puzzle.club.name}</div>

              <div className="flex items-center justify-between text-sm text-slate-300">
                <span>
                  Süre:{" "}
                  <span className={`font-mono font-bold ${left <= 10 && !finished ? "text-red-400" : "text-white"}`}>
                    {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
                  </span>
                </span>
                <span>
                  Skor:{" "}
                  <span className="font-bold text-emerald-300">
                    {alfabeFilled(state)}/{ALFABE_LETTERS}
                  </span>
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {puzzle.letters.map((entry, index) => {
                  const cell = state.cells[index]
                  const isSelected = !finished && selected === index
                  return (
                    <button
                      key={entry.letter}
                      ref={(el) => {
                        letterRefs.current[index] = el
                      }}
                      type="button"
                      disabled={finished || Boolean(cell)}
                      onClick={() => {
                        setSelected(isSelected ? null : index)
                        setNotice(null)
                      }}
                      className={`flex items-center gap-2 rounded-xl border px-2 py-2 text-left transition-colors ${
                        cell
                          ? "bg-emerald-600/70 border-emerald-400/50"
                          : isSelected
                            ? "bg-yellow-700/60 border-yellow-300/70"
                            : finished
                              ? "bg-slate-800/60 border-white/10"
                              : "bg-slate-800/60 border-white/10 hover:bg-slate-700/60"
                      }`}
                    >
                      <span className="w-7 shrink-0 text-center font-mono text-xl font-extrabold">{entry.letter}</span>
                      <span className="min-w-0 truncate text-xs font-bold">{cell?.name ?? ""}</span>
                    </button>
                  )
                })}
              </div>

              {!finished && (
                <>
                  {selected === null ? (
                    <p className="text-sm text-slate-400 text-center">Bir harf seç.</p>
                  ) : (
                    <div className="flex flex-col gap-1">
                      <p className="text-xs text-slate-400 text-center">{puzzle.letters[selected].letter} harfi</p>
                      <PlayerSearch onSelect={guess} hints="years" autoFocus />
                    </div>
                  )}
                  {notice && <p className="text-sm text-amber-300 text-center">{notice}</p>}
                  <Button onClick={stop} className="bg-slate-700 hover:bg-slate-600 text-white rounded-xl">
                    Bitir
                  </Button>
                </>
              )}
            </>
          )}

          {finished && (
            <>
              <div className="glass rounded-2xl px-4 py-3">
                <ul className="flex flex-col gap-1.5 text-sm">
                  {puzzle.letters.map((entry) => (
                    <li key={entry.letter} className="flex gap-3">
                      <span className="w-4 shrink-0 font-mono font-extrabold text-yellow-300">{entry.letter}</span>
                      <span className="text-slate-200">{entry.examples.map((example) => example.name).join(", ")}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <ResultPanel
                game="alfabe"
                dateKey={daily.dateKey}
                score={alfabeFilled(state)}
                shareText={alfabeShareText(state, daily.number, `${SHARE_ORIGIN}${NEW_GAMES.alfabe.path}`)}
                shareButtonRef={resultShareRef}
              />
            </>
          )}
        </>
      )}
    </GameShell>
  )
}
