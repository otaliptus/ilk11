"use client"

import { useEffect, useRef, useState, type CSSProperties } from "react"
import { getDisplayBoxes, normalizePlayerName } from "@/lib/utils"
import {
  buildWordleRowAnnouncement,
  buildWordleTileLabel,
  getWordleLetterStatus,
} from "@/lib/ilk11-a11y"
import { getStatusLabel, StatusGlyph } from "@/components/ui/status-indicator"

interface WordleGridProps {
  word: string
  guesses: string[]
  currentGuess: string
  maxGuesses?: number
}

export function WordleGrid({ word, guesses, currentGuess, maxGuesses = 8 }: WordleGridProps) {
  // Show all rows up to maxGuesses for stable layout (no flicker from dynamic resizing)
  const rows = Array(maxGuesses).fill(null)
  const displayBoxes = getDisplayBoxes(word)
  const normalizedWord = normalizePlayerName(word)
  const prevGuessesLengthRef = useRef(guesses.length)
  const viewportRef = useRef<HTMLDivElement>(null)
  const activeRowRef = useRef<HTMLDivElement>(null)
  const [liveAnnouncement, setLiveAnnouncement] = useState("")

  // On short screens scroll just the grid, keeping the keyboard and the next guess visible.
  const activeRow = Math.min(guesses.length, maxGuesses - 1)
  useEffect(() => {
    const viewport = viewportRef.current
    const row = activeRowRef.current
    if (!viewport || !row) return
    const reveal = () => {
      const bottom = row.offsetTop + row.offsetHeight
      if (bottom > viewport.scrollTop + viewport.clientHeight) viewport.scrollTop = bottom - viewport.clientHeight
      else if (row.offsetTop < viewport.scrollTop) viewport.scrollTop = row.offsetTop
    }
    reveal()
    const observer = new ResizeObserver(reveal)
    observer.observe(viewport)
    observer.observe(row)
    return () => observer.disconnect()
  }, [activeRow])

  useEffect(() => {
    if (guesses.length > prevGuessesLengthRef.current) {
      const latestIndex = guesses.length - 1
      const latestGuess = guesses[latestIndex]
      setLiveAnnouncement(buildWordleRowAnnouncement(word, latestGuess, latestIndex + 1))
    } else if (guesses.length < prevGuessesLengthRef.current) {
      setLiveAnnouncement("")
    }
    prevGuessesLengthRef.current = guesses.length
  }, [guesses, word])

  const boxCount = displayBoxes.length
  const gapPx = boxCount > 22 ? 1 : boxCount > 18 ? 2 : boxCount > 10 ? 3 : 5
  // Long names can narrow the columns without squeezing the letter and its status together.
  const spaceCount = displayBoxes.filter(b => b.isSpecial && b.char === ' ').length
  const effectiveCols = (boxCount - spaceCount) + spaceCount * 0.4
  const totalGapPx = (boxCount - 1) * gapPx
  const containerMax = `calc((100cqi - ${totalGapPx}px) / ${effectiveCols})`
  const gridStyle = {
    "--cell": `min(clamp(30px, 5dvh, 42px), ${containerMax})`,
    "--row": "max(28px, var(--cell))",
    "--gap": `${gapPx}px`,
    rowGap: "4px",
    fontSize: "min(18px, calc(var(--row) * 0.46), calc(var(--cell) * 0.9))",
  } as CSSProperties
  const rowStyle = {
    gridTemplateColumns: displayBoxes.map(box => 
      box.isSpecial && box.char === ' ' ? 'calc(var(--cell) * 0.4)' : 'var(--cell)'
    ).join(' '),
    columnGap: "var(--gap)",
  } as CSSProperties
  const cellStyle = {
    width: "var(--cell)",
    height: "var(--row)",
    borderRadius: "min(7px, calc(var(--cell) * 0.22))",
    borderWidth: "clamp(1px, calc(var(--cell) / 14), 2px)",
  } as CSSProperties

  return (
    <div ref={viewportRef} className="relative min-h-0 w-full overflow-y-auto overscroll-contain" style={{ containerType: "inline-size" }}>
    <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
      {liveAnnouncement}
    </div>
    <div className="grid" style={gridStyle}>
      {rows.map((_, rowIndex) => {
        const isCurrentRow = rowIndex === guesses.length
        const guess = isCurrentRow ? currentGuess : guesses[rowIndex]
        const shouldShowStatus = !isCurrentRow && guesses[rowIndex] !== undefined

        return (
          <div
            key={rowIndex}
            ref={rowIndex === activeRow ? activeRowRef : null}
            role="group"
            aria-label={`Tahmin ${rowIndex + 1}`}
            className="mx-auto grid w-fit justify-center"
            style={rowStyle}
          >
            {displayBoxes.map((box, colIndex) => {
              if (box.isSpecial) {
                // Space separator: narrower gap, no border/background
                const isSpace = box.char === ' '
                return (
                  <span
                    key={colIndex}
                    className="flex items-center justify-center font-bold text-slate-400"
                    aria-hidden="true"
                  >
                    {isSpace ? '' : box.char}
                  </span>
                )
              }

              const normalizedGuessIndex = displayBoxes
                .slice(0, colIndex)
                .filter(b => b.isSpecial)
                .length
              const letter = guess?.[colIndex - normalizedGuessIndex] ?? ""
              const status = shouldShowStatus ? 
                getWordleLetterStatus(normalizedWord, guess, colIndex - normalizedGuessIndex) :
                "empty"

              return (
                <div
                  key={colIndex}
                  role="img"
                  aria-label={buildWordleTileLabel(letter, status)}
                  className={`flex flex-col items-center justify-center gap-px font-bold leading-none transition-colors duration-200 shadow-md ${
                    status === "empty"
                      ? "bg-slate-800 border-solid border-slate-400"
                      : status === "absent"
                        ? "bg-slate-700 border-solid border-slate-300 text-white"
                        : status === "present"
                          ? "bg-amber-700 border-solid border-amber-200 text-white shadow-amber-700/30"
                          : "bg-emerald-700 border-solid border-emerald-300 text-white shadow-emerald-700/30"
                  } ${letter ? 'animate-pop' : ''}`}
                  style={cellStyle}
                >
                  <span>{letter}</span>
                  {status !== "empty" && (
                    <>
                      <span className="flex h-[8px] w-full shrink-0 items-center justify-center">
                        <StatusGlyph status={status} size="xxs" className="max-h-full max-w-full" />
                      </span>
                      <span className="sr-only">{getStatusLabel(status)}</span>
                    </>
                  )}
                </div>
              )
            })}
          </div>
        )
      })}
    </div>
    </div>
  )
}
