"use client"

import { useEffect, useRef, useState, type CSSProperties } from "react"
import { getDisplayBoxes, normalizePlayerName } from "@/lib/utils"
import {
  buildWordleRowAnnouncement,
  buildWordleTileLabel,
  getWordleLetterStatus,
} from "@/lib/ilk11-a11y"
import { StatusIndicator } from "@/components/ui/status-indicator"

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
  const [liveAnnouncement, setLiveAnnouncement] = useState("")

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
  const denseGrid = boxCount > 18
  const gapPx = boxCount > 26 ? 2 : boxCount > 20 ? 3 : boxCount > 14 ? 4 : 5
  const sizeConfig =
    boxCount > 26
      ? { min: 14, vmin: 2.8, max: 22 }
      : boxCount > 22
        ? { min: 15, vmin: 3.2, max: 24 }
        : boxCount > 18
          ? { min: 16, vmin: 3.6, max: 26 }
          : boxCount > 14
            ? { min: 18, vmin: 4, max: 30 }
            : boxCount > 10
              ? { min: 22, vmin: 4.5, max: 34 }
              : { min: 24, vmin: 5.2, max: 38 }
  // Cap cell size to prevent horizontal overflow on long multi-word names
  const spaceCount = displayBoxes.filter(b => b.isSpecial && b.char === ' ').length
  const effectiveCols = (boxCount - spaceCount) + spaceCount * 0.4
  const totalGapPx = (boxCount - 1) * gapPx
  const baseClamp = `clamp(${sizeConfig.min}px, ${sizeConfig.vmin}vmin, ${sizeConfig.max}px)`
  const containerMax = `calc((100cqi - ${totalGapPx}px) / ${effectiveCols})`
  const cellSize = `min(${baseClamp}, ${containerMax})`
  const letterSizeClass = boxCount > 26
    ? "text-[clamp(0.55rem,1.8vw,0.9rem)]"
    : denseGrid
      ? "text-[clamp(0.65rem,2vw,1rem)]"
      : "text-[clamp(0.75rem,2.6vw,1.125rem)]"
  const gridStyle = {
    "--cell": cellSize,
    "--gap": `${gapPx}px`,
    rowGap: `${gapPx + 1}px`,
  } as CSSProperties
  const rowStyle = {
    gridTemplateColumns: displayBoxes.map(box => 
      box.isSpecial && box.char === ' ' ? 'calc(var(--cell) * 0.4)' : 'var(--cell)'
    ).join(' '),
    columnGap: "var(--gap)",
  } as CSSProperties
  const cellStyle = {
    width: "var(--cell)",
    height: "var(--cell)",
  } as CSSProperties

  return (
    <div style={{ containerType: 'inline-size' } as CSSProperties}>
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
                    className={`flex items-center justify-center font-bold text-slate-400 ${letterSizeClass} ${isSpace ? '' : 'px-0.5 sm:px-1'}`}
                    style={isSpace ? { width: 'calc(var(--cell) * 0.4)', height: 'var(--cell)' } : cellStyle}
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
                  className={`relative flex items-center justify-center rounded-lg font-bold transition-all duration-200 shadow-md ${letterSizeClass} ${
                    status === "empty"
                      ? "bg-slate-700/80 border-2 border-solid border-slate-600/50"
                      : status === "absent"
                        ? "bg-slate-600 border-2 border-solid border-slate-400/70 text-slate-200"
                        : status === "present"
                          ? "bg-amber-700 border-2 border-dashed border-amber-200 text-white shadow-amber-700/30"
                          : "bg-emerald-700 border-2 border-solid border-emerald-300 text-white shadow-emerald-700/30"
                  } ${letter ? 'animate-pop' : ''}`}
                  style={cellStyle}
                >
                  {letter}
                  {status !== "empty" && (
                    <StatusIndicator
                      status={status}
                      variant="corner"
                      size={denseGrid ? "xxs" : "xs"}
                      hideGlyph={boxCount > 22}
                    />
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
