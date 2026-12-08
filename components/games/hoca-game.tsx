"use client"

import { useId } from "react"
import { GameShell } from "@/components/games/game-shell"
import { PlayerSearch } from "@/components/games/player-search"
import { ResultPanel } from "@/components/games/result-panel"
import { useDailyPuzzle, useStoredState } from "@/lib/games/client"
import {
  HOCA_GREY_KIT,
  HOCA_KITS,
  HOCA_STAGES,
  type HocaAnswer,
  type HocaState,
  hocaFinished,
  hocaFlag,
  hocaGuess,
  hocaInitialState,
  hocaMarks,
  hocaPuzzleId,
  hocaScore,
  hocaSeasonLabel,
  hocaSeasons,
  hocaShareText,
} from "@/lib/games/hoca"
import { NEW_GAMES, SHARE_ORIGIN } from "@/lib/games/meta"
import type { HocaPuzzle } from "@/lib/games/types"
import { DEFAULT_TEAM_CONFIG, type TeamConfig } from "@/lib/teams"

const RULES = [
  "Bir Süper Lig maçında sahaya çıkan ilk 11'in forma numaraları ve uyrukları verilir.",
  "Sırayla takımı, sezonu, rakibi ve teknik direktörü tahmin et. Her biri için tek hakkın var.",
  "Maçlar 2000/01 sezonundan bu yana oynananlar arasından seçilir.",
]

const SHIRT_PATH = "M12 22 L22 8 Q50 18 78 8 L88 22 L95 38 L82 44 L82 95 Q50 102 18 95 L18 44 L5 38 Z"

function Shirt({ number, kit }: { number: number; kit: TeamConfig }) {
  const id = useId().replace(/:/g, "")
  const fill = kit.pattern === "striped" ? `url(#s${id})` : kit.pattern === "half" ? `url(#h${id})` : kit.primary
  return (
    <svg viewBox="0 0 100 105" className="h-11 w-11 sm:h-14 sm:w-14 drop-shadow-[0_3px_5px_rgba(0,0,0,0.45)]">
      <defs>
        <pattern id={`s${id}`} width="20" height="100" patternUnits="userSpaceOnUse">
          <rect width="10" height="100" fill={kit.primary} />
          <rect x="10" width="10" height="100" fill={kit.secondary} />
        </pattern>
        <linearGradient id={`h${id}`} x1="0" x2="1" y1="0" y2="0">
          <stop offset="0.5" stopColor={kit.primary} />
          <stop offset="0.5" stopColor={kit.secondary} />
        </linearGradient>
      </defs>
      <path d={SHIRT_PATH} fill={fill} stroke="rgba(0,0,0,0.25)" strokeWidth="1.5" />
      <path d="M38 12 Q50 22 62 12" fill="none" stroke={kit.secondary} strokeWidth="4" strokeLinecap="round" />
      <text
        x="50"
        y="60"
        textAnchor="middle"
        dominantBaseline="middle"
        fill="white"
        stroke="rgba(0,0,0,0.7)"
        strokeWidth="3"
        paintOrder="stroke"
        fontWeight="bold"
        fontSize="32"
        style={{ fontFamily: "system-ui, sans-serif" }}
      >
        {number}
      </text>
    </svg>
  )
}

function Pitch({ puzzle, kit }: { puzzle: HocaPuzzle; kit: TeamConfig }) {
  const counts = [1, ...puzzle.formation.split("-").map(Number)]
  const rows = counts.map((count, index) => {
    const start = counts.slice(0, index).reduce((sum, value) => sum + value, 0)
    return puzzle.players.slice(start, start + count)
  })
  return (
    <div className="relative w-full aspect-square overflow-hidden rounded-xl bg-slate-900 shadow-2xl">
      <div className="absolute inset-0 gradient-pitch m-[1%] rounded" />
      <svg className="absolute inset-0 h-full w-full" viewBox="0 0 100 120" preserveAspectRatio="none" aria-hidden="true">
        <g fill="none" stroke="rgba(255,255,255,0.25)" strokeWidth="0.6">
          <rect x="2" y="2" width="96" height="116" rx="1.5" />
          <line x1="2" y1="60" x2="98" y2="60" />
          <circle cx="50" cy="60" r="9" />
          <rect x="22" y="2" width="56" height="17" />
          <rect x="22" y="101" width="56" height="17" />
        </g>
      </svg>
      <div className="relative z-10 grid h-full py-2" style={{ gridTemplateRows: `repeat(${rows.length}, 1fr)` }}>
        {[...rows].reverse().map((row, rowIndex) => (
          <div key={rowIndex} className="flex items-center justify-around px-1">
            {row.map((player, index) => (
              <div key={index} className="flex flex-col items-center">
                <Shirt number={player.number} kit={kit} />
                <span className="text-lg leading-none" title={player.country} aria-label={player.country}>
                  {hocaFlag(player.country)}
                </span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}

function formatDate(date: string): string {
  return new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`)
  )
}

function stageValue(puzzle: HocaPuzzle, stage: number): [string, string?] {
  if (stage === 0) return [puzzle.team.name]
  if (stage === 1) return [hocaSeasonLabel(puzzle.season)]
  if (stage === 2) {
    const [home, away] = puzzle.home ? [puzzle.team, puzzle.opponent] : [puzzle.opponent, puzzle.team]
    return [`${home.name} - ${away.name}`, formatDate(puzzle.date)]
  }
  return [puzzle.coach.name]
}

export function HocaGame() {
  const { daily, error } = useDailyPuzzle("hoca")
  const storageKey = daily ? `hoca:${daily.dateKey}:${hocaPuzzleId(daily.puzzle)}` : null
  const { state, setState, ready } = useStoredState<HocaState>(storageKey, hocaInitialState)

  const puzzle = daily?.puzzle
  const finished = Boolean(puzzle && ready && hocaFinished(state))
  const stage = state.answers.length
  const marks = puzzle ? hocaMarks(puzzle, state) : []
  const kit = puzzle && stage > 0 ? HOCA_KITS[puzzle.team.id] ?? DEFAULT_TEAM_CONFIG : HOCA_GREY_KIT

  const answer = (value: HocaAnswer) => setState(hocaGuess(state, value))

  return (
    <GameShell game="hoca" number={daily?.number} rules={RULES} finished={finished} error={error} loading={!daily || !ready}>
      {puzzle && daily && (
        <>
          <Pitch puzzle={puzzle} kit={kit} />

          <ol className="glass rounded-2xl overflow-hidden text-sm">
            {HOCA_STAGES.map((label, index) => {
              const done = index < stage
              const [value, detail] = done ? stageValue(puzzle, index) : []
              const tone = !done ? "" : marks[index] ? "bg-emerald-600/30" : "bg-red-700/30"
              return (
                <li
                  key={label}
                  className={`flex items-center gap-3 px-3 py-2 ${index > 0 ? "border-t border-white/5" : ""} ${tone} ${
                    index === stage ? "ring-1 ring-inset ring-emerald-400/60" : ""
                  }`}
                >
                  <span className="w-12 flex-shrink-0 text-xs text-slate-400">{label}</span>
                  <span className="flex-1 min-w-0">
                    {done ? (
                      <>
                        <span className="block font-bold text-white">{value}</span>
                        {detail && <span className="block text-xs text-slate-300">{detail}</span>}
                        {!marks[index] && (
                          <span className="block text-xs text-red-200/80 line-through">{state.answers[index].name}</span>
                        )}
                      </>
                    ) : (
                      <span className="text-slate-500">?</span>
                    )}
                  </span>
                  {done && <span className="font-bold">{marks[index] ? "✓" : "✗"}</span>}
                </li>
              )
            })}
          </ol>

          {stage === 0 && <PlayerSearch key="team" source="teams" placeholder="Takım ara" onSelect={answer} />}
          {stage === 1 && (
            <div className="grid grid-cols-5 gap-1.5">
              {hocaSeasons(daily.dateKey).map((season) => (
                <button
                  key={season}
                  type="button"
                  onClick={() => answer({ id: season, name: hocaSeasonLabel(season) })}
                  className="rounded-lg border border-white/10 bg-slate-800/70 py-2 font-mono text-xs text-white hover:bg-slate-700/70"
                >
                  {hocaSeasonLabel(season)}
                </button>
              ))}
            </div>
          )}
          {stage === 2 && <PlayerSearch key="opponent" source="teams" placeholder="Rakip ara" onSelect={answer} />}
          {stage === 3 && (
            <PlayerSearch key="coach" source="coaches" hints="years" placeholder="Teknik direktör ara" onSelect={answer} />
          )}

          {finished && (
            <ResultPanel
              game="hoca"
              dateKey={daily.dateKey}
              score={hocaScore(puzzle, state)}
              shareText={hocaShareText(puzzle, state, daily.number, `${SHARE_ORIGIN}${NEW_GAMES.hoca.path}`)}
            />
          )}
        </>
      )}
    </GameShell>
  )
}
