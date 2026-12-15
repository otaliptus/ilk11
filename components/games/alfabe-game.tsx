"use client"

import { useEffect, useRef, useState } from "react"
import { TimerOff } from "lucide-react"
import { Button } from "@/components/ui/button"
import { StatusGlyph, getStatusLabel } from "@/components/ui/status-indicator"
import { StatusMessage } from "@/components/ui/status-message"
import { useAnnounce } from "@/components/live-announcer"
import { GameShell } from "@/components/games/game-shell"
import { PlayerSearch } from "@/components/games/player-search"
import { ResultPanel } from "@/components/games/result-panel"
import { type PlayerOption, useDailyPuzzle, useStoredState } from "@/lib/games/client"
import { findNextUnsolvedIndex, useCompletionFocus, useFocusReturn } from "@/lib/games/use-focus-return"
import { getCountdownAnnouncement } from "@/lib/games/countdown-announce"
import {
  ALFABE_LETTERS,
  ALFABE_SECONDS,
  type AlfabeResult,
  type AlfabeState,
  alfabeDisableTimer,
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
import { CUP_RULE, NEW_GAMES, SHARE_ORIGIN } from "@/lib/games/meta"

const RULES = [
  "Her harfe, adı ya da soyadı o harfle başlayan ve bu kulüpte en az bir Süper Lig veya Türkiye Kupası maçına çıkmış bir oyuncu yaz.",
  `1985/86'dan beri oynanan maçlar sayılır. ${CUP_RULE} Kadroda olmak yetmez.`,
  "İsminin her kelimesi sayılır: İrfan Can Kahveci → I, C ya da K. Tek isimli oyuncularda o isim: Alex → A.",
  "Ç, Ş, İ, Ö, Ü harfleri C, S, I, O, U sayılır.",
  `Başla'ya bastığında ${ALFABE_SECONDS} saniyen başlar. İstersen başlamadan önce ya da oyun sırasında süreyi kapatıp süresiz oynayabilirsin; süresiz turlar günlük sıralamaya gönderilmez.`,
]

function message(result: AlfabeResult, letter: string, club: string): string | null {
  if (result === "letter") return `Adı da soyadı da ${letter} ile başlamıyor.`
  if (result === "club") return `${club} formasıyla kayıtlı Süper Lig veya Türkiye Kupası maçı yok.`
  if (result === "duplicate") return "Bu oyuncuyu zaten kullandın."
  return null
}

function AlfabeTimer({ state, finished }: { state: AlfabeState; finished: boolean }) {
  const untimed = Boolean(state.untimed)
  const [left, setLeft] = useState(() => alfabeSecondsLeft(state, Date.now()))
  const announce = useAnnounce()
  const prevLeftRef = useRef<number | null>(null)
  const prevStartedAtRef = useRef<number | null | undefined>(state.startedAt)

  useEffect(() => {
    if (untimed) return
    const sync = () => {
      const next = alfabeSecondsLeft(state, Date.now())
      setLeft((prev) => (prev === next ? prev : next))
      return next
    }
    const current = sync()
    if (!state.startedAt || finished || current === 0) return
    const timer = setInterval(() => {
      if (sync() === 0) clearInterval(timer)
    }, 250)
    return () => clearInterval(timer)
  }, [state, finished, untimed])

  useEffect(() => {
    if (untimed || !state.startedAt) {
      prevLeftRef.current = null
      prevStartedAtRef.current = state.startedAt
      return
    }
    if (prevStartedAtRef.current !== state.startedAt) {
      prevLeftRef.current = null
      prevStartedAtRef.current = state.startedAt
    }
    const prevLeft = prevLeftRef.current
    prevLeftRef.current = left
    if (finished && !(prevLeft !== null && prevLeft > 0 && left === 0 && !state.stopped)) {
      return
    }
    const next = getCountdownAnnouncement(prevLeft, left)
    if (next) {
      announce(next.message, next.politeness)
    }
  }, [left, finished, untimed, state.startedAt, state.stopped, announce])

  return (
    <span>
      Süre:{" "}
      {untimed ? (
        <span className="font-mono font-bold text-white">Süresiz</span>
      ) : (
        <span className={`font-mono font-bold ${left <= 10 && !finished ? "text-red-400" : "text-white"}`}>
          {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
        </span>
      )}
    </span>
  )
}

export function AlfabeGame() {
  const { daily, error } = useDailyPuzzle("alfabe")
  const storageKey = daily ? `alfabe:${daily.dateKey}:${alfabePuzzleId(daily.puzzle)}` : null
  const { state, setState, ready } = useStoredState<AlfabeState>(storageKey, alfabeInitialState)
  const [selected, setSelected] = useState<number | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const announce = useAnnounce()
  const [untimedChoice, setUntimedChoice] = useState(false)
  const letterRefs = useRef<(HTMLButtonElement | null)[]>([])
  const restoreFocus = useFocusReturn()

  const [expiredAt, setExpiredAt] = useState<number | null>(null)
  const puzzle = daily?.puzzle
  const started = Boolean(state.startedAt)
  const untimed = Boolean(state.untimed)
  const expired = Boolean(state.startedAt && !untimed && expiredAt === state.startedAt)
  const finished = ready && (expired || alfabeFinished(state, Date.now()))
  const resultShareRef = useCompletionFocus(ready && started, finished)

  useEffect(() => {
    if (!ready || !state.startedAt || finished || untimed) return
    const startedAt = state.startedAt
    const remaining = startedAt + ALFABE_SECONDS * 1000 - Date.now()
    if (remaining <= 0) {
      setExpiredAt(startedAt)
      return
    }
    const timer = setTimeout(() => setExpiredAt(startedAt), remaining)
    return () => clearTimeout(timer)
  }, [ready, state.startedAt, finished, untimed])

  const guess = (player: PlayerOption) => {
    if (!puzzle || selected === null) return
    const currentCell = selected
    const timestamp = Date.now()
    const outcome = alfabeGuess(puzzle, state, currentCell, player, timestamp)
    const nextNotice = message(outcome.result, puzzle.letters[currentCell].letter, puzzle.club.name)
    setState(outcome.state)
    if (nextNotice && nextNotice === notice) {
      announce(nextNotice, "assertive")
    }
    setNotice(nextNotice)
    if (outcome.result === "correct") {
      setSelected(null)
      if (!alfabeFinished(outcome.state, timestamp)) {
        const nextCell = findNextUnsolvedIndex(outcome.state.cells, currentCell)
        restoreFocus(() => (nextCell !== null ? letterRefs.current[nextCell] : resultShareRef.current))
      }
    }
  }

  const stop = () => {
    setSelected(null)
    setNotice(null)
    setState(alfabeStop(state, Date.now()))
  }

  const disableTimer = () => {
    setState(alfabeDisableTimer(state, Date.now()))
    const targetIndex = selected ?? findNextUnsolvedIndex(state.cells, -1)
    restoreFocus(() => (targetIndex !== null ? letterRefs.current[targetIndex] : resultShareRef.current))
  }

  return (
    <GameShell game="alfabe" number={daily?.number} rules={RULES} finished={finished} error={error} loading={!daily || !ready}>
      {puzzle && daily && (
        <>
          {!started && !finished ? (
            <div className="flex flex-col gap-3">
              <label className="flex items-start gap-3 rounded-xl border border-white/10 bg-slate-800/50 px-3.5 py-3 cursor-pointer hover:bg-slate-800/70 transition-colors">
                <input
                  type="checkbox"
                  checked={untimedChoice}
                  onChange={(event) => setUntimedChoice(event.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-white/20 bg-slate-900 accent-emerald-500 cursor-pointer"
                />
                <span className="flex flex-col gap-0.5">
                  <span className="text-sm font-semibold text-white">Süresiz oyna</span>
                  <span className="text-xs text-slate-400">
                    Süre sınırı olmadan oynarsın; skorun günlük sıralamaya gönderilmez.
                  </span>
                </span>
              </label>
              <Button
                variant="warning"
                onClick={() => {
                  setState(alfabeStart(state, Date.now(), { untimed: untimedChoice }))
                  restoreFocus(() => letterRefs.current[0])
                }}
                className="h-14 text-lg font-bold rounded-xl"
              >
                {untimedChoice ? "Başla · Süresiz" : `Başla · ${ALFABE_SECONDS} saniye`}
              </Button>
            </div>
          ) : (
            <>
              <div className="text-center text-xl font-extrabold">{puzzle.club.name}</div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2 text-sm text-slate-300">
                  <div className="flex items-center gap-2 flex-wrap">
                    <AlfabeTimer state={state} finished={finished} />
                    {!finished && !untimed && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={disableTimer}
                        className="h-7 px-2.5 text-xs bg-slate-800/60 border-white/15 text-slate-200 hover:bg-slate-700/70 hover:text-white rounded-lg gap-1.5"
                      >
                        <TimerOff aria-hidden="true" className="h-3.5 w-3.5" />
                        Süreyi kapat
                      </Button>
                    )}
                  </div>
                  <span>
                    Skor:{" "}
                    <span className="font-bold text-emerald-300">
                      {alfabeFilled(state)}/{ALFABE_LETTERS}
                    </span>
                  </span>
                </div>
                {!finished && (
                  <p className="text-xs text-slate-400">
                    {untimed
                      ? "Süresiz modda oynuyorsun; skorun günlük sıralamaya gönderilmez."
                      : "Süresiz moda geçersen skorun günlük sıralamaya gönderilmez."}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {puzzle.letters.map((entry, index) => {
                  const cell = state.cells[index]
                  const isSelected = !finished && selected === index
                  const stateText = cell
                    ? getStatusLabel("correct")
                    : isSelected
                      ? getStatusLabel("selected")
                      : null
                  return (
                    <button
                      key={entry.letter}
                      ref={(el) => {
                        letterRefs.current[index] = el
                      }}
                      type="button"
                      aria-pressed={isSelected}
                      disabled={finished || Boolean(cell)}
                      // Blurring the input collapses the list and can move the grid before the click lands.
                      onMouseDown={(event) => {
                        if (selected !== null) event.preventDefault()
                      }}
                      onClick={() => {
                        setSelected(isSelected ? null : index)
                        setNotice(null)
                      }}
                      className={`flex items-center gap-2 rounded-xl border px-2 py-2 text-left transition-colors ${
                        cell
                          ? "bg-emerald-600/70 border-solid border-emerald-300/80"
                          : isSelected
                            ? "bg-yellow-700/60 border-solid border-yellow-300 ring-1 ring-yellow-200/70"
                            : finished
                              ? "bg-slate-800 border-solid border-slate-400"
                              : "bg-slate-800 border-solid border-slate-400 hover:bg-slate-700/60"
                      }`}
                    >
                      <span className="w-7 shrink-0 text-center font-mono text-xl font-extrabold">{entry.letter}</span>
                      <span className="min-w-0 flex-1 truncate text-xs font-bold">{cell?.name ?? ""}</span>
                      {cell && (
                        <StatusGlyph status="correct" size="xs" className="shrink-0 text-emerald-100" />
                      )}
                      {!cell && isSelected && (
                        <StatusGlyph status="selected" size="xs" className="shrink-0 text-yellow-100" />
                      )}
                      {stateText && <span className="sr-only">, {stateText}</span>}
                    </button>
                  )
                })}
              </div>

              {!finished && (
                <>
                  {selected === null ? (
                    <p className="text-sm text-slate-400 text-center">Bir harf seç.</p>
                  ) : (
                    <PlayerSearch
                      source={NEW_GAMES.alfabe.searchSource}
                      key={selected}
                      label={`${puzzle.letters[selected].letter} harfi · Oyuncu ara`}
                      onSelect={guess}
                      onQueryChange={() => setNotice(null)}
                      hints="years"
                      autoFocus
                    />
                  )}
                  <StatusMessage as="p" variant="alert" className="text-sm text-amber-300 text-center">
                    {notice}
                  </StatusMessage>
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
                leaderboardDisabledMessage={
                  untimed ? "Süresiz modda oynandığı için skor günlük sıralamaya gönderilmez." : undefined
                }
              />
            </>
          )}
        </>
      )}
    </GameShell>
  )
}
