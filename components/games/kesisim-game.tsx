"use client"

import { useMemo, useRef, useState } from "react"
import { ClubCrest } from "@/components/games/club-crest"
import { GameShell } from "@/components/games/game-shell"
import { Button } from "@/components/ui/button"
import { PlayerSearch } from "@/components/games/player-search"
import { ResultPanel } from "@/components/games/result-panel"
import { type PlayerOption, useDailyPuzzle, usePlayerIndex, useStoredState } from "@/lib/games/client"
import { findNextUnsolvedIndex, useFocusReturn } from "@/lib/games/use-focus-return"
import {
  KESISIM_GUESSES,
  type KesisimState,
  kesisimFilled,
  kesisimFinished,
  kesisimGiveUp,
  kesisimGuess,
  kesisimInitialState,
  kesisimPuzzleId,
  kesisimShareText,
} from "@/lib/games/kesisim"
import { NEW_GAMES, SHARE_ORIGIN } from "@/lib/games/meta"

const RULES = [
  "Her kutuya, satır ve sütundaki iki takımda da Süper Lig maçına çıkmış bir oyuncu yaz.",
  "2000/01 sonrası Süper Lig'de oynamış oyuncular geçer, kariyerlerinin tamamı sayılır.",
  "9 hakkın var. Yanlış tahmin de bir hak harcar.",
  "Bir oyuncu yalnızca bir kutuda kullanılabilir.",
]

const MESSAGES: Record<string, string> = {
  wrong: "Bu oyuncu iki takımda da oynamadı.",
  duplicate: "Bu oyuncuyu zaten kullandın.",
}

export function KesisimGame() {
  const { daily, error } = useDailyPuzzle("kesisim")
  const storageKey = daily ? `kesisim:${daily.dateKey}:${kesisimPuzzleId(daily.puzzle)}` : null
  const { state, setState, ready } = useStoredState<KesisimState>(storageKey, kesisimInitialState)
  const [selected, setSelected] = useState<number | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const cellRefs = useRef<(HTMLButtonElement | null)[]>([])
  const resultShareRef = useRef<HTMLButtonElement | null>(null)
  const restoreFocus = useFocusReturn()
  const { players } = usePlayerIndex()
  const names = useMemo(() => new Map(players?.map((player) => [player.id, player.name]) ?? []), [players])

  const puzzle = daily?.puzzle
  const finished = ready && kesisimFinished(state)

  const guess = (player: PlayerOption) => {
    if (!puzzle || selected === null) return
    const currentCell = selected
    const outcome = kesisimGuess(puzzle, state, currentCell, player)
    setState(outcome.state)
    setMessage(MESSAGES[outcome.result] ?? null)
    if (outcome.result === "correct" || outcome.result === "wrong") {
      setSelected(null)
      if (kesisimFinished(outcome.state)) {
        restoreFocus(() => resultShareRef.current)
      } else if (outcome.result === "wrong") {
        restoreFocus(() => cellRefs.current[currentCell])
      } else {
        const nextCell = findNextUnsolvedIndex(outcome.state.cells, currentCell)
        restoreFocus(() => (nextCell !== null ? cellRefs.current[nextCell] : resultShareRef.current))
      }
    }
  }

  return (
    <GameShell game="kesisim" number={daily?.number} rules={RULES} finished={finished} error={error} loading={!daily || !ready}>
      {puzzle && (
        <>
          <div className="flex items-center justify-between text-sm text-slate-300">
            <span>
              Kalan hak: <span className="font-bold text-white">{KESISIM_GUESSES - state.used}</span>
            </span>
            <span>
              Skor: <span className="font-bold text-emerald-300">{kesisimFilled(state)}/9</span>
            </span>
          </div>

          <div className="grid grid-cols-[minmax(0,1.15fr)_repeat(3,minmax(0,1fr))] gap-1.5">
            <div />
            {puzzle.cols.map((club) => (
              <div key={club.id} className="flex items-end justify-center px-0.5 pb-1" aria-label={club.name}>
                <ClubCrest id={club.id} name={club.name} />
              </div>
            ))}
            {puzzle.rows.map((rowClub, row) => (
              <div key={rowClub.id} className="contents">
                <div className="flex items-center justify-center pr-1" aria-label={rowClub.name}>
                  <ClubCrest id={rowClub.id} name={rowClub.name} />
                </div>
                {puzzle.cols.map((colClub, col) => {
                  const index = row * 3 + col
                  const cell = state.cells[index]
                  const answers = puzzle.answers[index]
                  const isSelected = selected === index
                  return (
                    <button
                      key={colClub.id}
                      ref={(el) => {
                        cellRefs.current[index] = el
                      }}
                      type="button"
                      disabled={!finished && Boolean(cell)}
                      onClick={() => {
                        setSelected(isSelected ? null : index)
                        setMessage(null)
                      }}
                      className={`aspect-square rounded-xl border p-1 flex flex-col items-center justify-center text-center shadow-md shadow-black/20 transition-all active:scale-[0.97] ${
                        cell
                          ? `bg-emerald-600/70 ${isSelected ? "border-sky-300" : "border-emerald-400/50"}`
                          : isSelected
                            ? "bg-sky-700/60 border-sky-300/70"
                            : "bg-slate-800/60 border-white/10 hover:bg-slate-700/60"
                      }`}
                    >
                      {cell ? (
                        <span className="text-[11px] sm:text-xs font-bold leading-tight break-words">{cell.name}</span>
                      ) : finished ? (
                        <span className="flex flex-col gap-0.5">
                          <span className="text-[10px] sm:text-[11px] text-slate-300 leading-tight break-words">
                            {names.get(answers[0]) ?? ""}
                          </span>
                          <span className="text-[10px] text-slate-500">{answers.length} oyuncu</span>
                        </span>
                      ) : null}
                    </button>
                  )
                })}
              </div>
            ))}
          </div>

          {!finished && selected !== null && (
            <div className="flex flex-col gap-1">
              <p className="flex items-center justify-center gap-2 text-slate-300">
                <ClubCrest id={puzzle.rows[Math.floor(selected / 3)].id} name={puzzle.rows[Math.floor(selected / 3)].name} className="h-6 w-6" />
                <span aria-hidden="true">×</span>
                <ClubCrest id={puzzle.cols[selected % 3].id} name={puzzle.cols[selected % 3].name} className="h-6 w-6" />
                <span className="sr-only">
                  {puzzle.rows[Math.floor(selected / 3)].name} × {puzzle.cols[selected % 3].name}
                </span>
              </p>
              <PlayerSearch onSelect={guess} hints="years" autoFocus />
            </div>
          )}
          {!finished && selected === null && <p className="text-sm text-slate-400 text-center">Bir kutu seç.</p>}
          {message && !finished && <p className="text-sm text-amber-300 text-center">{message}</p>}

          {!finished && state.used > 0 && (
            <Button
              onClick={() => {
                setState(kesisimGiveUp(state))
                setSelected(null)
                restoreFocus(() => resultShareRef.current)
              }}
              className="bg-slate-700 hover:bg-slate-600 text-white rounded-xl"
            >
              Pes et
            </Button>
          )}

          {finished && selected === null && <p className="text-sm text-slate-400 text-center">Oyuncuları görmek için bir kutu seç.</p>}
          {finished && selected !== null && (
            <div className="rounded-xl border border-white/10 bg-slate-900/60 p-3 flex flex-col gap-2">
              <p className="flex items-center justify-center gap-2">
                <ClubCrest id={puzzle.rows[Math.floor(selected / 3)].id} name={puzzle.rows[Math.floor(selected / 3)].name} className="h-6 w-6" />
                <span aria-hidden="true" className="text-slate-400">
                  ×
                </span>
                <ClubCrest id={puzzle.cols[selected % 3].id} name={puzzle.cols[selected % 3].name} className="h-6 w-6" />
                <span className="text-slate-300 text-sm">· {puzzle.answers[selected].length} oyuncu</span>
                <span className="sr-only">
                  {puzzle.rows[Math.floor(selected / 3)].name} × {puzzle.cols[selected % 3].name}
                </span>
              </p>
              <ul className="grid grid-cols-2 gap-x-3 gap-y-1 max-h-60 overflow-y-auto text-sm">
                {puzzle.answers[selected]
                  .map((id) => ({ id, name: names.get(id) ?? "" }))
                  .filter((player) => player.name)
                  .sort((a, b) => a.name.localeCompare(b.name, "tr"))
                  .map((player) => (
                    <li
                      key={player.id}
                      className={state.cells[selected]?.player === player.id ? "font-bold text-emerald-300" : "text-slate-200"}
                    >
                      {player.name}
                    </li>
                  ))}
              </ul>
            </div>
          )}

          {finished && daily && (
            <ResultPanel
              game="kesisim"
              dateKey={daily.dateKey}
              score={kesisimFilled(state)}
              shareText={kesisimShareText(state, daily.number, `${SHARE_ORIGIN}${NEW_GAMES.kesisim.path}`)}
              shareButtonRef={resultShareRef}
            />
          )}
        </>
      )}
    </GameShell>
  )
}
