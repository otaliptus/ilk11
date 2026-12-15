"use client"

import { type KeyboardEvent as ReactKeyboardEvent, type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { StatusGlyph } from "@/components/ui/status-indicator"
import { useAnnounce } from "@/components/live-announcer"
import {
  InteractiveGrid,
  InteractiveGridCell,
  InteractiveGridRow,
  useRovingGrid,
} from "@/components/ui/interactive-grid"
import { GameShell } from "@/components/games/game-shell"
import { ResultPanel } from "@/components/games/result-panel"
import { useDailyPuzzle, useStoredState } from "@/lib/games/client"
import { useCompletionFocus } from "@/lib/games/use-focus-return"
import {
  type BulmacaCell,
  type BulmacaDir,
  type BulmacaState,
  bulmacaCells,
  bulmacaClues,
  bulmacaEntryCell,
  bulmacaErase,
  bulmacaFinished,
  bulmacaInitialState,
  bulmacaLetterRight,
  bulmacaLocked,
  bulmacaNextWord,
  bulmacaNumbers,
  bulmacaPuzzleId,
  bulmacaReveal,
  bulmacaScore,
  bulmacaShareText,
  bulmacaShown,
  bulmacaStep,
  bulmacaType,
  bulmacaWordAt,
  foldLetter,
  wordCells,
} from "@/lib/games/bulmaca"
import { NEW_GAMES, SHARE_ORIGIN } from "@/lib/games/meta"
import type { BulmacaPuzzle } from "@/lib/games/types"

const RULES = [
  "İpuçlarındaki Süper Lig oyuncularının soyadlarını yaz. Tek isimle bilinenlerde o isim: Alex.",
  "Kulüp ipuçlarında Süper Lig ve Türkiye Kupası maçları sayılır. İstatistikler Süper Lig'e aittir.",
  "Bir kareye dokun ve yaz. Aynı kareye yeniden dokunmak yönü değiştirir.",
  "Türkçe karakter yok: Ç, Ğ, İ, Ö, Ş, Ü yerine C, G, I, O, S, U.",
  "Doğru kelime yeşile döner. Bitir'e basınca cevaplar açılır, doğru harfler yeşil olur. Puan: bulduğun kelime sayısı.",
]

const KEYS = [
  ["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"],
  ["A", "S", "D", "F", "G", "H", "J", "K", "L"],
  ["Z", "X", "C", "V", "B", "N", "M", "Backspace"],
]

const ARROWS: Record<BulmacaDir, string> = { across: "→", down: "↓" }

type Cursor = { cell: number; dir: BulmacaDir }

export function buildBulmacaCellLabel({
  row,
  col,
  startNumber,
  shown,
  cellEntry,
  numbers,
  solved,
  isRight,
  isWrongRevealed,
}: {
  row: number
  col: number
  startNumber?: number
  shown: string
  cellEntry?: BulmacaCell
  numbers: number[]
  solved: boolean
  isRight: boolean
  isWrongRevealed: boolean
}): string {
  const visiblePrefix = [startNumber !== undefined ? String(startNumber) : null, shown || null]
    .filter((part): part is string => part !== null)
    .join(" ")
  const clueParts = [
    cellEntry?.across !== undefined ? `${numbers[cellEntry.across]} soldan sağa` : null,
    cellEntry?.down !== undefined ? `${numbers[cellEntry.down]} yukarıdan aşağı` : null,
  ].filter((part): part is string => part !== null)
  const clueInfo = clueParts.length > 0 ? clueParts.join(", ") : null
  const stateLabel = shown
    ? solved
      ? "çözüldü"
      : isRight
        ? "doğru"
        : isWrongRevealed
          ? "yanlış"
          : null
    : "boş"
  return [visiblePrefix || null, `Satır ${row + 1}`, `Sütun ${col + 1}`, clueInfo, stateLabel]
    .filter((part): part is string => part !== null)
    .join(", ")
}

export function handleBulmacaGridKeyDown(
  event: Pick<ReactKeyboardEvent<HTMLDivElement>, "key" | "ctrlKey" | "metaKey" | "altKey" | "preventDefault">,
  {
    finished,
    requestFocusSync,
    move,
    erase,
    type,
  }: {
    finished: boolean
    requestFocusSync: () => void
    move: (dir: BulmacaDir, step: 1 | -1) => void
    erase: () => void
    type: (letter: string) => void
  }
): boolean {
  if (event.ctrlKey || event.metaKey || event.altKey || finished) return false
  const arrows: Record<string, [BulmacaDir, 1 | -1]> = {
    ArrowLeft: ["across", -1],
    ArrowRight: ["across", 1],
    ArrowUp: ["down", -1],
    ArrowDown: ["down", 1],
  }
  if (arrows[event.key]) {
    event.preventDefault()
    requestFocusSync()
    move(...arrows[event.key])
    return true
  }
  if (event.key === "Backspace") {
    event.preventDefault()
    requestFocusSync()
    erase()
    return true
  }
  if (event.key.length === 1 && foldLetter(event.key)) {
    event.preventDefault()
    requestFocusSync()
    type(event.key)
    return true
  }
  return false
}

export function Grid({
  puzzle,
  state,
  cursor,
  finished,
  onTap,
  onKeyDown,
  gridRef,
  getTabIndex,
}: {
  puzzle: BulmacaPuzzle
  state: BulmacaState
  cursor: Cursor | null
  finished: boolean
  onTap: (cell: number) => void
  onKeyDown?: (event: ReactKeyboardEvent<HTMLDivElement>) => void
  gridRef: RefObject<HTMLDivElement>
  getTabIndex: (cell: number) => 0 | -1
}) {
  const cells = useMemo(() => bulmacaCells(puzzle), [puzzle])
  const numbers = useMemo(() => bulmacaNumbers(puzzle), [puzzle])
  const locked = bulmacaLocked(puzzle, state)
  const starts = new Map(puzzle.words.map((word, index) => [word.row * puzzle.cols + word.col, numbers[index]]))
  const current = cursor && !finished ? bulmacaWordAt(cells, cursor.cell, cursor.dir) : null
  const active = new Set(current ? wordCells(puzzle, puzzle.words[current.index]) : [])

  return (
    <InteractiveGrid
      ref={gridRef}
      aria-label="Bulmaca ızgarası"
      onKeyDown={onKeyDown}
      className="mx-auto flex flex-col gap-[3px]"
      style={{ width: `min(100%, ${puzzle.cols * 2.75}rem)` }}
    >
      {Array.from({ length: puzzle.rows }, (_, row) => (
        <InteractiveGridRow
          key={row}
          className="grid gap-[3px]"
          style={{ gridTemplateColumns: `repeat(${puzzle.cols}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: puzzle.cols }, (_, col) => {
            const cell = row * puzzle.cols + col
            if (!cells.has(cell)) {
              return <div key={cell} role="presentation" aria-hidden="true" className="aspect-square" />
            }
            const solved = locked.has(cell)
            const isRight = solved || (state.revealed && bulmacaLetterRight(cells, state, cell))
            const isWrongRevealed = state.revealed && !isRight
            const selected = !finished && cursor?.cell === cell
            const isActiveWord = !finished && active.has(cell)
            const tone = isRight
              ? "bg-emerald-600/80 border-solid border-emerald-300 text-white"
              : isWrongRevealed
                ? "bg-red-900/50 border-solid border-red-300/80 text-red-100"
                : selected
                  ? "bg-lime-500/80 border-2 border-solid border-lime-100 ring-2 ring-white/80 text-slate-950"
                  : isActiveWord
                    ? "bg-lime-800/70 border-solid border-lime-300/80 text-white"
                    : "bg-slate-800 border-slate-400 text-white"
            const shown = bulmacaShown(cells, state, cell, locked)
            const label = buildBulmacaCellLabel({
              row,
              col,
              startNumber: starts.get(cell),
              shown,
              cellEntry: cells.get(cell),
              numbers,
              solved,
              isRight,
              isWrongRevealed,
            })
            return (
              <InteractiveGridCell key={cell} className="aspect-square">
                <button
                  type="button"
                  data-cell={cell}
                  tabIndex={finished ? -1 : getTabIndex(cell)}
                  disabled={finished}
                  aria-label={label}
                  aria-current={selected ? "true" : undefined}
                  onClick={() => onTap(cell)}
                  className={`relative grid grid-rows-[12px_1fr] h-full w-full rounded-md border focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background font-mono text-[clamp(12px,4.5vw,20px)] font-extrabold leading-none select-none touch-manipulation transition-colors ${tone}`}
                >
                  <span aria-hidden="true" className="flex items-center justify-between px-1 pt-0.5">
                    <span className="text-[9px] font-bold opacity-80">{starts.get(cell)}</span>
                    {(isRight || isWrongRevealed) && <StatusGlyph status={isRight ? "correct" : "wrong"} size="xxs" />}
                  </span>
                  <span className="place-self-center">{shown}</span>
                </button>
              </InteractiveGridCell>
            )
          })}
        </InteractiveGridRow>
      ))}
    </InteractiveGrid>
  )
}

function Keyboard({ onKey }: { onKey: (key: string) => void }) {
  return (
    <div role="group" aria-label="Ekran klavyesi" className="flex flex-col gap-1.5 select-none">
      {KEYS.map((row) => (
        <div key={row[0]} className="flex justify-center gap-1">
          {row.map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => onKey(key)}
              aria-label={key === "Backspace" ? "Sil" : key}
              className={`${key === "Backspace" ? "flex-[1.6]" : "flex-1"} h-11 min-w-0 rounded-md bg-slate-600/90 border border-slate-400/40 text-white text-sm font-bold touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-300 active:brightness-125 active:scale-[0.94] transition`}
            >
              {key === "Backspace" ? "⌫" : key}
            </button>
          ))}
        </div>
      ))}
    </div>
  )
}

export function BulmacaGame() {
  const { daily, error } = useDailyPuzzle("bulmaca")
  const storageKey = daily ? `bulmaca:${daily.dateKey}:${bulmacaPuzzleId(daily.puzzle)}` : null
  const { state, setState, ready } = useStoredState<BulmacaState>(storageKey, bulmacaInitialState)
  const [cursor, setCursor] = useState<Cursor | null>(null)
  const announce = useAnnounce()
  const prevScoreRef = useRef<number | null>(null)
  const prevWordKeyRef = useRef<string | null>(null)

  const puzzle = daily?.puzzle
  const finished = Boolean(puzzle && ready && bulmacaFinished(puzzle, state))
  const resultShareRef = useCompletionFocus(Boolean(puzzle && ready), finished)
  const cells = useMemo(() => (puzzle ? bulmacaCells(puzzle) : new Map()), [puzzle])
  const numbers = useMemo(() => (puzzle ? bulmacaNumbers(puzzle) : []), [puzzle])
  const current = cursor ? bulmacaWordAt(cells, cursor.cell, cursor.dir) : null
  const score = bulmacaScore(state)
  const activeWordKey = !finished && current ? `${current.index}:${current.dir}` : null

  useEffect(() => {
    if (!puzzle || !ready) return

    const prevScore = prevScoreRef.current
    const prevWordKey = prevWordKeyRef.current
    prevScoreRef.current = score
    if (activeWordKey !== null) {
      prevWordKeyRef.current = activeWordKey
    }

    const parts: string[] = []
    if (prevScore !== null && score > prevScore) {
      parts.push(
        finished
          ? `Bulmaca tamamlandı. Skor: ${score}/${puzzle.words.length}.`
          : `Kelime çözüldü. Skor: ${score}/${puzzle.words.length}.`
      )
    }

    if (!finished && current && activeWordKey !== null && prevWordKey !== null && activeWordKey !== prevWordKey) {
      const dirLabel = current.dir === "across" ? "soldan sağa" : "yukarıdan aşağı"
      parts.push(`${numbers[current.index]} ${dirLabel}: ${puzzle.words[current.index].clue}`)
    }

    if (parts.length > 0) {
      announce(parts.join(" "), "polite")
    }
  }, [puzzle, ready, score, finished, current, activeWordKey, numbers, announce])

  const isCellFocusable = useCallback(
    (cell: number) => !finished && cells.has(cell),
    [finished, cells]
  )
  const { containerRef: gridRef, focusCell, getTabIndex } = useRovingGrid<HTMLDivElement>({
    rows: puzzle?.rows ?? 0,
    cols: puzzle?.cols ?? 0,
    activeIndex: cursor?.cell ?? null,
    isCellFocusable,
  })

  const shouldFocusRef = useRef(false)
  const [focusTick, setFocusTick] = useState(0)

  const requestFocusSync = useCallback(() => {
    shouldFocusRef.current = true
    setFocusTick((tick) => tick + 1)
  }, [])

  useEffect(() => {
    if (!shouldFocusRef.current || !cursor || finished) return
    shouldFocusRef.current = false
    focusCell(cursor.cell)
  }, [cursor, finished, focusCell, focusTick])

  // Start on the first unsolved word.
  useEffect(() => {
    if (!puzzle || !ready || cursor || finished) return
    const index = bulmacaNextWord(puzzle, state, -1) ?? 0
    setCursor({ cell: bulmacaEntryCell(puzzle, state, index, bulmacaLocked(puzzle, state)), dir: puzzle.words[index].dir })
  }, [puzzle, ready, cursor, finished, state])

  const selectWord = useCallback(
    (index: number, from: BulmacaState = state) => {
      if (!puzzle) return
      setCursor({ cell: bulmacaEntryCell(puzzle, from, index, bulmacaLocked(puzzle, from)), dir: puzzle.words[index].dir })
    },
    [puzzle, state]
  )

  const tap = (cell: number) => {
    if (!cursor || cursor.cell !== cell) {
      const word = bulmacaWordAt(cells, cell, cursor?.dir ?? "across")
      if (word) setCursor({ cell, dir: word.dir })
      return
    }
    const other: BulmacaDir = cursor.dir === "across" ? "down" : "across"
    if (cells.get(cell)?.[other] !== undefined) setCursor({ cell, dir: other })
  }

  const type = useCallback(
    (letter: string) => {
      if (!puzzle || !cursor || !current || finished) return
      const locked = bulmacaLocked(puzzle, state)
      const cell = locked.has(cursor.cell) ? bulmacaStep(puzzle, current.index, cursor.cell, 1, locked) : cursor.cell
      if (cell === null) return
      const next = bulmacaType(puzzle, state, cell, letter)
      if (next === state) return
      setState(next)
      if (bulmacaFinished(puzzle, next)) return
      if (next.solved.includes(current.index)) {
        const word = bulmacaNextWord(puzzle, next, current.index)
        if (word !== null) selectWord(word, next)
        return
      }
      const step = bulmacaStep(puzzle, current.index, cell, 1, bulmacaLocked(puzzle, next))
      setCursor({ cell: step ?? cell, dir: current.dir })
    },
    [puzzle, cursor, current, finished, state, setState, selectWord]
  )

  const erase = useCallback(() => {
    if (!puzzle || !cursor || !current || finished) return
    const locked = bulmacaLocked(puzzle, state)
    if (state.letters[cursor.cell] && !locked.has(cursor.cell)) {
      setState(bulmacaErase(puzzle, state, cursor.cell))
      return
    }
    const previous = bulmacaStep(puzzle, current.index, cursor.cell, -1, locked)
    if (previous === null) return
    setState(bulmacaErase(puzzle, state, previous))
    setCursor({ cell: previous, dir: current.dir })
  }, [puzzle, cursor, current, finished, state, setState])

  // Arrow keys: turn to that direction first, then move to the next letter cell that way.
  const move = useCallback(
    (dir: BulmacaDir, step: 1 | -1) => {
      if (!puzzle || !cursor) return
      if (cursor.dir !== dir && cells.get(cursor.cell)?.[dir] !== undefined) {
        setCursor({ cell: cursor.cell, dir })
        return
      }
      let row = Math.floor(cursor.cell / puzzle.cols)
      let col = cursor.cell % puzzle.cols
      for (;;) {
        if (dir === "across") col += step
        else row += step
        if (row < 0 || col < 0 || row >= puzzle.rows || col >= puzzle.cols) return
        const cell = row * puzzle.cols + col
        const word = bulmacaWordAt(cells, cell, dir)
        if (word) {
          setCursor({ cell, dir: word.dir })
          return
        }
      }
    },
    [puzzle, cursor, cells]
  )

  const press = useCallback(
    (key: string) => {
      if (key === "Backspace") erase()
      else type(key)
    },
    [erase, type]
  )

  // Physical keyboards (scoped to InteractiveGrid focus).
  const handleGridKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      handleBulmacaGridKeyDown(event, { finished, requestFocusSync, move, erase, type })
    },
    [finished, requestFocusSync, move, erase, type]
  )

  const clueList = (dir: BulmacaDir, title: string) =>
    puzzle && (
      <div className="glass min-w-0 rounded-2xl px-1.5 py-2">
        <h2 className="mb-1 px-1 text-[11px] font-bold uppercase tracking-wide text-slate-400">{title}</h2>
        <ul className="flex flex-col gap-1">
          {bulmacaClues(puzzle, dir).map((index) => {
            const word = puzzle.words[index]
            const solved = state.solved.includes(index)
            const selected = !finished && current?.index === index
            return (
              <li key={index}>
                <button
                  type="button"
                  disabled={finished}
                  aria-pressed={selected}
                  aria-current={selected ? "true" : undefined}
                  onClick={() => {
                    requestFocusSync()
                    selectWord(index)
                  }}
                  className={`flex w-full items-start gap-1.5 rounded-lg border-l-2 px-1.5 py-1 text-left text-[13px] leading-snug transition-colors ${
                    selected
                      ? "bg-lime-700/50 border-lime-200"
                      : "border-transparent hover:bg-white/5"
                  } ${solved ? "text-emerald-300" : finished ? "text-red-200" : "text-slate-100"}`}
                >
                  <span className="w-4 shrink-0 text-right font-mono font-bold">{numbers[index]}</span>
                  <span className="min-w-0 flex-1">
                    {word.clue}
                    {finished && <span className="block text-[11px] text-slate-300">{word.name}</span>}
                  </span>
                  {solved && (
                    <span className="mt-0.5 shrink-0">
                      <StatusGlyph status="correct" size="sm" className="text-emerald-300" />
                      <span className="sr-only">Doğru</span>
                    </span>
                  )}
                  {!solved && finished && (
                    <span className="mt-0.5 shrink-0">
                      <StatusGlyph status="wrong" size="sm" className="text-red-300" />
                      <span className="sr-only">Yanlış</span>
                    </span>
                  )}
                </button>
              </li>
            )
          })}
        </ul>
      </div>
    )

  return (
    <GameShell game="bulmaca" number={daily?.number} rules={RULES} finished={finished} error={error} loading={!daily || !ready}>
      {puzzle && daily && (
        <>
          <div className="text-right text-sm text-slate-300">
            Skor:{" "}
            <span className="font-bold text-emerald-300">
              {bulmacaScore(state)}/{puzzle.words.length}
            </span>
          </div>

          <Grid
            puzzle={puzzle}
            state={state}
            cursor={cursor}
            finished={finished}
            onTap={tap}
            onKeyDown={handleGridKeyDown}
            gridRef={gridRef}
            getTabIndex={getTabIndex}
          />

          {!finished && (
            <>
              <div className="flex min-h-[3rem] items-center gap-2 rounded-xl bg-lime-900/40 border border-lime-500/30 px-3 py-2 text-sm">
                {current && (
                  <>
                    <span className="shrink-0 font-mono font-bold text-lime-300">
                      {numbers[current.index]}
                      {ARROWS[current.dir]}
                    </span>
                    <span className="leading-snug">{puzzle.words[current.index].clue}</span>
                  </>
                )}
              </div>
              <Keyboard onKey={press} />
              <Button onClick={() => setState(bulmacaReveal(puzzle, state))} className="bg-slate-700 hover:bg-slate-600 text-white rounded-xl">
                Bitir
              </Button>
            </>
          )}

          {finished && (
            <ResultPanel
              game="bulmaca"
              dateKey={daily.dateKey}
              score={bulmacaScore(state)}
              shareText={bulmacaShareText(puzzle, state, daily.number, `${SHARE_ORIGIN}${NEW_GAMES.bulmaca.path}`)}
              shareButtonRef={resultShareRef}
            />
          )}

          <div className="grid grid-cols-2 items-start gap-2">
            {clueList("across", "Soldan sağa")}
            {clueList("down", "Yukarıdan aşağı")}
          </div>
        </>
      )}
    </GameShell>
  )
}
