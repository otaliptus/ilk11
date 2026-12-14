"use client"

import { useId, useState } from "react"
import { Flag } from "@/components/games/flag"
import { GameShell } from "@/components/games/game-shell"
import { Button } from "@/components/ui/button"
import { GameOutcomeBanner } from "@/components/ui/game-outcome-banner"
import { StatusMessage } from "@/components/ui/status-message"
import { useAnnounce } from "@/components/live-announcer"
import { PlayerSearch } from "@/components/games/player-search"
import { ResultPanel } from "@/components/games/result-panel"
import { useDailyPuzzle, useStoredState } from "@/lib/games/client"
import { useCompletionFocus } from "@/lib/games/use-focus-return"
import {
  HOCA_CLUES,
  HOCA_GREY_KIT,
  HOCA_GUESSES,
  HOCA_KITS,
  HOCA_REGIONS,
  type HocaState,
  hocaClues,
  hocaFinished,
  hocaGiveUp,
  hocaGuess,
  hocaInitialState,
  hocaPuzzleId,
  hocaScore,
  hocaSeasonLabel,
  hocaShareText,
  hocaSolved,
} from "@/lib/games/hoca"
import { formatScore, NEW_GAMES, SHARE_ORIGIN } from "@/lib/games/meta"
import type { HocaPuzzle } from "@/lib/games/types"
import { DEFAULT_TEAM_CONFIG, type TeamConfig } from "@/lib/teams"

const RULES = [
  "Bir Süper Lig maçında sahaya çıkan ilk 11'in uyrukları verilir. Takımı bul.",
  "Her yanlış tahminde bir ipucu açılır: önce forma numaraları, sonra sezon, bölge, teknik direktör ve rakip.",
  `${HOCA_GUESSES} hakkın var. Maçlar 2000/01 sezonundan bu yana seçilir.`,
]

const SHIRT_PATH = "M12 22 L22 8 Q50 18 78 8 L88 22 L95 38 L82 44 L82 95 Q50 102 18 95 L18 44 L5 38 Z"

function Shirt({ number, kit }: { number: number | null; kit: TeamConfig }) {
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

function Pitch({ puzzle, kit, numbers, finished }: {
  puzzle: HocaPuzzle
  kit: TeamConfig
  numbers: boolean
  finished: boolean
}) {
  const counts = [1, ...puzzle.formation.split("-").map(Number)]
  const rows = counts.map((count, index) => {
    const start = counts.slice(0, index).reduce((sum, value) => sum + value, 0)
    return puzzle.players.slice(start, start + count)
  })
  return (
    <div className="relative w-full overflow-hidden rounded-xl bg-slate-900 shadow-2xl">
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
      <div
        className={`relative z-10 grid w-full px-2 py-3 ${finished ? "gap-y-3" : "aspect-square min-h-min auto-rows-fr gap-y-1"}`}
      >
        {[...rows].reverse().map((row, rowIndex) => (
          <div key={rowIndex} className={`flex justify-around gap-1 ${finished ? "items-start" : "items-center"}`}>
            {row.map((player, index) => (
              <div key={index} className="flex min-w-0 flex-1 flex-col items-center">
                <Shirt number={numbers ? player.number : null} kit={kit} />
                <Flag country={player.country} className="mt-1 h-3.5 w-5" />
                {finished && (
                  <span className="mt-1 max-w-full rounded bg-slate-950/80 px-0.5 py-0.5 text-balance text-center font-sans text-[clamp(10px,3vw,12px)] font-semibold leading-tight text-white [overflow-wrap:anywhere] min-[360px]:px-1">
                    {player.name}
                  </span>
                )}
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

function clueValue(puzzle: HocaPuzzle, clue: number): [string, string?] {
  if (clue === 1) return [hocaSeasonLabel(puzzle.season)]
  if (clue === 2) return [HOCA_REGIONS[puzzle.team.id] ?? ""]
  if (clue === 3) return [puzzle.coach.name]
  return [`${puzzle.opponent.name} · ${puzzle.home ? "iç saha" : "deplasman"}`, formatDate(puzzle.date)]
}

export function HocaGame() {
  const { daily, error } = useDailyPuzzle("hoca")
  const storageKey = daily ? `hoca-takim:${daily.dateKey}:${hocaPuzzleId(daily.puzzle)}` : null
  const { state, setState, ready } = useStoredState<HocaState>(storageKey, hocaInitialState)
  const [message, setMessage] = useState<string | null>(null)
  const announce = useAnnounce()

  const puzzle = daily?.puzzle
  const finished = Boolean(puzzle && ready && hocaFinished(puzzle, state))
  const score = puzzle && finished ? hocaScore(puzzle, state) : 0
  const resultRef = useCompletionFocus<HTMLDivElement>(Boolean(puzzle && ready), finished)
  const open = puzzle ? hocaClues(puzzle, state) : 0
  const kit = puzzle && finished ? HOCA_KITS[puzzle.team.id] ?? DEFAULT_TEAM_CONFIG : HOCA_GREY_KIT

  const guess = (team: { id: number; name: string }) => {
    if (!puzzle) return
    const outcome = hocaGuess(puzzle, state, { id: team.id, name: team.name })
    const nextMessage = outcome.result === "duplicate" ? "Bu takımı zaten denedin." : null
    setState(outcome.state)
    if (nextMessage && nextMessage === message) {
      announce(nextMessage, "assertive")
    }
    setMessage(nextMessage)
    if (outcome.result !== "duplicate") {
      if (hocaFinished(puzzle, outcome.state)) {
        if (hocaSolved(puzzle, outcome.state)) {
          announce(`Kazandın. ${puzzle.team.name}.`, "polite")
        } else {
          announce(`Kaybettin. Doğru cevap: ${puzzle.team.name}.`, "polite")
        }
      } else {
        const remaining = HOCA_GUESSES - outcome.state.guesses.length
        announce(`Yanlış tahmin: ${team.name}. Kalan hak: ${remaining}.`, "polite")
      }
    }
  }

  return (
    <GameShell game="hoca" number={daily?.number} rules={RULES} finished={finished} error={error} loading={!daily || !ready}>
      {puzzle && daily && (
        <>
          <div
            ref={resultRef}
            tabIndex={finished ? -1 : undefined}
            role="group"
            aria-label={finished ? `${puzzle.team.name} ilk 11'i` : "İlk 11"}
            className="flex scroll-mt-16 flex-col gap-3 rounded-xl"
          >
            {finished && (
              <GameOutcomeBanner
                outcome={hocaSolved(puzzle, state) ? "win" : "loss"}
                badgeLabel={`${hocaSolved(puzzle, state) ? "Bildin" : "Bilemedin"} · ${formatScore("hoca", score)}`}
                answer={puzzle.team.name}
              />
            )}
            <Pitch puzzle={puzzle} kit={kit} numbers={open > 0} finished={finished} />
          </div>

          <ol aria-label="Takım ipuçları" className="glass rounded-2xl overflow-hidden text-sm">
            {HOCA_CLUES.map((label, index) => {
              if (index === 0 && open > 0) {
                return (
                  <li key={label} className="px-3 py-2 text-center font-bold text-emerald-400">
                    {label}
                  </li>
                )
              }
              const [value, detail] = clueValue(puzzle, index)
              return (
                <li key={label} className={`flex items-center gap-3 px-3 py-2 ${index > 0 ? "border-t border-white/5" : ""}`}>
                  <span className="w-28 flex-shrink-0 text-xs text-slate-400">{label}</span>
                  {index < open ? (
                    <span className="flex-1 min-w-0">
                      <span className="block font-bold text-white">{value}</span>
                      {detail && <span className="block text-xs text-slate-300">{detail}</span>}
                    </span>
                  ) : (
                    <span className="flex-1 h-4 rounded bg-slate-700/60"><span className="sr-only">İpucu henüz açılmadı</span></span>
                  )}
                </li>
              )
            })}
          </ol>

          {!finished && (
            <>
              <div className="text-sm text-slate-300">
                Kalan hak: <span className="font-bold text-white">{HOCA_GUESSES - state.guesses.length}</span>
              </div>
              <PlayerSearch key="team" source="teams" placeholder="Takım ara" onSelect={guess} />
            </>
          )}
          <StatusMessage as="p" variant="alert" className="text-sm text-amber-300 text-center">
            {!finished ? message : null}
          </StatusMessage>

          {state.guesses.length > 0 && (
            <ul aria-label="Tahminler" className="flex flex-col gap-1">
              {state.guesses.map((entry) => (
                <li
                  key={entry.id}
                  className={`rounded-lg px-3 py-1.5 text-sm ${
                    entry.id === puzzle.team.id ? "bg-emerald-600/40 text-emerald-100" : "bg-red-900/30 text-red-200"
                  }`}
                >
                  <span aria-hidden="true">{entry.id === puzzle.team.id ? "✓" : "✗"}</span>
                  <span className="sr-only">{entry.id === puzzle.team.id ? "Doğru" : "Yanlış"}</span> {entry.name}
                </li>
              ))}
            </ul>
          )}

          {!finished && state.guesses.length > 0 && (
            <Button
              onClick={() => {
                setState(hocaGiveUp(state))
                setMessage(null)
                announce(`Kaybettin. Doğru cevap: ${puzzle.team.name}.`, "polite")
              }}
              className="bg-slate-700 hover:bg-slate-600 text-white rounded-xl"
            >
              Pes et
            </Button>
          )}

          {finished && (
            <ResultPanel
              game="hoca"
              dateKey={daily.dateKey}
              score={score}
              shareText={hocaShareText(puzzle, state, daily.number, `${SHARE_ORIGIN}${NEW_GAMES.hoca.path}`)}
            />
          )}
        </>
      )}
    </GameShell>
  )
}
