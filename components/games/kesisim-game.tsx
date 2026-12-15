"use client"

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react"
import { ClubCrest } from "@/components/games/club-crest"
import { StatusGlyph } from "@/components/ui/status-indicator"
import { GameShell } from "@/components/games/game-shell"
import { Button } from "@/components/ui/button"
import { StatusMessage } from "@/components/ui/status-message"
import { useAnnounce } from "@/components/live-announcer"
import { useRovingGrid } from "@/components/ui/interactive-grid"
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { PlayerSearch } from "@/components/games/player-search"
import { ResultPanel } from "@/components/games/result-panel"
import { type PlayerOption, useDailyPuzzle, usePlayerIndex, useStoredState } from "@/lib/games/client"
import { findNextUnsolvedIndex, useFocusReturn } from "@/lib/games/use-focus-return"
import {
  KESISIM_GUESSES,
  KESISIM_TARGET,
  type KesisimState,
  kesisimFilled,
  kesisimFinished,
  kesisimGiveUp,
  kesisimGuess,
  kesisimInitialState,
  kesisimPuzzleId,
  kesisimShareText,
} from "@/lib/games/kesisim"
import { CUP_RULE, NEW_GAMES, SHARE_ORIGIN } from "@/lib/games/meta"

const RULES = [
  "Her kutuya, satır ve sütundaki iki takımda da en az bir Süper Lig veya Türkiye Kupası maçına çıkmış bir oyuncu yaz.",
  `1985/86'dan beri oynanan maçlar sayılır. ${CUP_RULE} Kadroda olmak yetmez.`,
  `Hedefin ${KESISIM_TARGET} kutuyu en fazla ${KESISIM_GUESSES} tahminde doldurmak. Her yeni tahmin bir hak harcar.`,
  "Her oyuncuyu yalnızca bir kez deneyebilirsin. Aynı oyuncuyu tekrar seçersen hak kaybetmezsin.",
]

const WRONG_CELL_MS = 1500
const DUPLICATE_MESSAGE = "Bu oyuncuyu zaten kullandın."

function KesisimCounter({ label, value, max, color }: {
  label: string
  value: number
  max: number
  color: "emerald" | "sky"
}) {
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-baseline justify-between gap-x-1 text-sm text-slate-200">
        {label}{" "}
        <span className="font-bold tabular-nums">
          <span className={color === "emerald" ? "text-emerald-300" : "text-sky-300"}>{value}</span>
          <span className="text-slate-300">/{max}</span>
        </span>
      </div>
      <div aria-hidden="true" className="flex gap-0.5 sm:gap-1">
        {Array.from({ length: max }, (_, i) => (
          <span
            key={i}
            className={`h-1.5 flex-1 rounded-sm ${i >= value ? "border border-slate-400 bg-slate-950" : color === "emerald" ? "bg-emerald-400" : "bg-sky-300"}`}
          />
        ))}
      </div>
    </div>
  )
}

export function KesisimCellAnswersPanel({
  headingId,
  rowClub,
  colClub,
  answers,
  names,
  selectedPlayerId,
}: {
  headingId?: string
  rowClub: { id: number; name: string }
  colClub: { id: number; name: string }
  answers: number[]
  names: Map<number, string>
  selectedPlayerId?: number
}) {
  const fallbackHeadingId = useId()
  const resolvedHeadingId = headingId ?? fallbackHeadingId

  return (
    <div className="rounded-xl border border-white/10 bg-slate-900/60 p-3 flex flex-col gap-2">
      <p id={resolvedHeadingId} className="flex items-center justify-center gap-2">
        <ClubCrest id={rowClub.id} name={rowClub.name} className="h-6 w-6" />
        <span aria-hidden="true" className="text-slate-400">
          ×
        </span>
        <ClubCrest id={colClub.id} name={colClub.name} className="h-6 w-6" />
        <span className="text-slate-300 text-sm">· {answers.length} oyuncu</span>
        <span className="sr-only">
          {rowClub.name} × {colClub.name}
        </span>
      </p>
      <div role="region" tabIndex={0} aria-labelledby={resolvedHeadingId} className="max-h-60 overflow-y-auto rounded-lg">
        <ul className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
          {answers
            .map((id) => ({ id, name: names.get(id) ?? "" }))
            .filter((player) => player.name)
            .sort((a, b) => a.name.localeCompare(b.name, "tr"))
            .map((player) => (
              <li
                key={player.id}
                className={selectedPlayerId === player.id ? "font-bold text-emerald-300" : "text-slate-200"}
              >
                {player.name}
              </li>
            ))}
        </ul>
      </div>
    </div>
  )
}

export function KesisimGame() {
  const cellAnswersHeadingId = useId()
  const { daily, error } = useDailyPuzzle("kesisim")
  const storageKey = daily ? `kesisim:${daily.dateKey}:${kesisimPuzzleId(daily.puzzle)}` : null
  const { state, setState, ready } = useStoredState<KesisimState>(storageKey, kesisimInitialState)
  const [selected, setSelected] = useState<number | null>(null)
  const [activeCell, setActiveCell] = useState<number>(0)
  const [duplicate, setDuplicate] = useState(false)
  const [wrongCell, setWrongCell] = useState<number | null>(null)
  const announce = useAnnounce()
  const cellRefs = useRef<(HTMLButtonElement | null)[]>([])
  const resultShareRef = useRef<HTMLButtonElement | null>(null)
  const restoreFocus = useFocusReturn()
  const { players } = usePlayerIndex(NEW_GAMES.kesisim.searchSource)
  const names = useMemo(() => new Map(players?.map((player) => [player.id, player.name]) ?? []), [players])

  const puzzle = daily?.puzzle
  const finished = ready && kesisimFinished(state)
  const filled = kesisimFilled(state)

  useEffect(() => {
    if (wrongCell === null) return
    const timeout = setTimeout(() => setWrongCell(null), WRONG_CELL_MS)
    return () => clearTimeout(timeout)
  }, [wrongCell])

  const isCellFocusable = useCallback(
    (index: number) => finished || !state.cells[index],
    [finished, state.cells]
  )
  const {
    containerRef: tableRef,
    getTabIndex,
    onKeyDown: onGridKeyDown,
  } = useRovingGrid<HTMLTableElement>({
    rows: 3,
    cols: 3,
    activeIndex: activeCell,
    isCellFocusable,
    onActiveChange: setActiveCell,
  })

  const guess = (player: PlayerOption) => {
    if (!puzzle || selected === null) return
    const currentCell = selected
    const outcome = kesisimGuess(puzzle, state, currentCell, player)
    setState(outcome.state)
    setDuplicate(outcome.result === "duplicate")
    if (outcome.result === "duplicate" && duplicate) {
      announce(DUPLICATE_MESSAGE, "assertive")
    }
    if (outcome.result === "wrong") {
      setWrongCell(currentCell)
      announce(`Yanlış tahmin: ${player.name}. Kalan hak: ${KESISIM_GUESSES - outcome.state.used}.`, "assertive")
    }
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
          <div className="space-y-2">
            {!finished && (
              <p className="text-center text-sm text-slate-200">
                <strong className="text-white">{KESISIM_TARGET} kutuyu</strong> en fazla{" "}
                <strong className="text-white">{KESISIM_GUESSES} tahminde</strong> doldur.
              </p>
            )}
            <div className="grid grid-cols-2 gap-5 sm:gap-8">
              <KesisimCounter label="Dolu kutu" value={filled} max={KESISIM_TARGET} color="emerald" />
              <KesisimCounter label="Kalan hak" value={KESISIM_GUESSES - state.used} max={KESISIM_GUESSES} color="sky" />
            </div>
          </div>

          <div className="-m-1.5">
            <Table
              ref={tableRef}
              onKeyDown={onGridKeyDown}
              className="table-fixed border-separate border-spacing-1.5 w-full"
            >
              <TableCaption className="sr-only">Kesişim oyun tablosu</TableCaption>
              <colgroup>
                <col className="w-[27.7%]" />
                <col className="w-[24.1%]" />
                <col className="w-[24.1%]" />
                <col className="w-[24.1%]" />
              </colgroup>
              <TableHeader>
                <TableRow>
                  <TableCell className="p-0" />
                  {puzzle.cols.map((club) => (
                    <TableHead key={club.id} scope="col" className="p-0 pb-1 align-bottom text-center font-normal">
                      <div className="flex items-end justify-center px-0.5">
                        <ClubCrest id={club.id} name={club.name} />
                      </div>
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {puzzle.rows.map((rowClub, row) => (
                  <TableRow key={rowClub.id}>
                    <TableHead scope="row" className="p-0 pr-1 align-middle text-center font-normal">
                      <div className="flex items-center justify-center">
                        <ClubCrest id={rowClub.id} name={rowClub.name} />
                      </div>
                    </TableHead>
                    {puzzle.cols.map((colClub, col) => {
                      const index = row * 3 + col
                      const cell = state.cells[index]
                      const answers = puzzle.answers[index]
                      const isSelected = selected === index
                      const samplePlayer = names.get(answers[0]) ?? ""
                      const isWrong = wrongCell === index
                      const cellStatus = isWrong
                        ? "yanlış tahmin"
                        : cell
                          ? `doğru tahmin: ${cell.name}`
                          : finished
                            ? `${samplePlayer ? `${samplePlayer}, ` : ""}${answers.length} oyuncu`
                            : "boş"
                      return (
                        <TableCell key={colClub.id} className="p-0 align-middle">
                          <button
                            type="button"
                            ref={(el) => {
                              cellRefs.current[index] = el
                            }}
                            data-cell={index}
                            tabIndex={!finished && Boolean(cell) ? -1 : getTabIndex(index)}
                            disabled={!finished && Boolean(cell)}
                            aria-pressed={isSelected}
                            aria-label={`${rowClub.name} ve ${colClub.name}, ${cellStatus}`}
                            onFocus={() => setActiveCell(index)}
                            onClick={() => {
                              setActiveCell(index)
                              setSelected(isSelected ? null : index)
                              setDuplicate(false)
                              setWrongCell(null)
                            }}
                            className={`relative aspect-square w-full rounded-xl border-2 p-1 flex flex-col items-center justify-center text-center shadow-md shadow-black/20 transition-all motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 active:scale-[0.97] ${
                              isWrong
                                ? "bg-yellow-300 border-yellow-100"
                                : cell
                                  ? `bg-emerald-800 ${isSelected ? "border-solid border-sky-200" : "border-emerald-300"}`
                                  : isSelected
                                    ? "bg-sky-800 border-solid border-sky-200"
                                    : "bg-slate-800 border-slate-400 hover:bg-slate-700"
                            }`}
                          >
                            {(cell || isSelected) && (
                              <StatusGlyph status={cell ? "correct" : "selected"} size="xs" className="absolute right-1 top-1 text-white" />
                            )}
                            {isWrong ? (
                              <StatusGlyph status="wrong" className="h-6 w-6 text-slate-950 sm:h-7 sm:w-7" />
                            ) : cell ? (
                              <span className="text-[11px] sm:text-xs font-bold leading-tight break-words">{cell.name}</span>
                            ) : finished ? (
                              <span className="flex flex-col gap-0.5">
                                <span className="text-[10px] sm:text-[11px] text-slate-300 leading-tight break-words">
                                  {samplePlayer}
                                </span>
                                <span className="text-[10px] text-muted-foreground">{answers.length} oyuncu</span>
                              </span>
                            ) : null}
                          </button>
                        </TableCell>
                      )
                    })}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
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
              <PlayerSearch source={NEW_GAMES.kesisim.searchSource} onSelect={guess} hints="years" autoFocus />
            </div>
          )}
          {!finished && selected === null && <p className="text-sm text-slate-400 text-center">Bir kutu seç.</p>}
          <StatusMessage as="p" variant="alert" className="text-sm text-amber-300 text-center">
            {!finished && duplicate ? DUPLICATE_MESSAGE : null}
          </StatusMessage>

          {!finished && state.used > 0 && (
            <Button
              onClick={() => {
                setState(kesisimGiveUp(state))
                setWrongCell(null)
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
            <KesisimCellAnswersPanel
              headingId={cellAnswersHeadingId}
              rowClub={puzzle.rows[Math.floor(selected / 3)]}
              colClub={puzzle.cols[selected % 3]}
              answers={puzzle.answers[selected]}
              names={names}
              selectedPlayerId={state.cells[selected]?.player}
            />
          )}

          {finished && daily && (
            <ResultPanel
              game="kesisim"
              dateKey={daily.dateKey}
              score={filled}
              shareText={kesisimShareText(state, daily.number, `${SHARE_ORIGIN}${NEW_GAMES.kesisim.path}`)}
              shareButtonRef={resultShareRef}
            />
          )}
        </>
      )}
    </GameShell>
  )
}
