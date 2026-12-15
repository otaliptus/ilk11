"use client"

import { STATS_LABEL, STATS_THROUGH } from "@/lib/games/season"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { GameScore } from "@/components/ui/game-score"
import { MeterBar } from "@/components/ui/meter-bar"
import { StatusMessage } from "@/components/ui/status-message"
import { useAnnounce } from "@/components/live-announcer"
import { GameShell } from "@/components/games/game-shell"
import { PlayerSearch } from "@/components/games/player-search"
import { ResultPanel } from "@/components/games/result-panel"
import { type PlayerOption, useDailyPuzzle, useStoredState } from "@/lib/games/client"
import { useCompletionFocus } from "@/lib/games/use-focus-return"
import {
  HEDEF_PICKS,
  HEDEF_STAT_LABELS,
  type HedefState,
  hedefOver,
  hedefFinished,
  hedefInitialState,
  hedefPick,
  hedefPuzzleId,
  hedefScore,
  hedefShareText,
  hedefStop,
  hedefTotal,
  hedefValue,
} from "@/lib/games/hedef"
import { NEW_GAMES, SHARE_ORIGIN } from "@/lib/games/meta"
import type { HedefPlayer } from "@/lib/games/types"

const RULES = [
  `En fazla ${HEDEF_PICKS} oyuncu seç. Her seçim, oyuncunun o kulüpteki toplamını gösterir.`,
  `Toplamlara 1985/86 sezonundan ${STATS_THROUGH} tarihine kadar oynanan Süper Lig maçları dahildir.`,
  "Bu dönemde kulüp formasıyla Süper Lig maçına çıkmayan oyuncu 0 getirir ve bir hak harcar.",
  "Hedefi aşmak serbest. Puan hedefe yakınlığa göre: tam isabet 100, her %1 sapma 1 puan.",
  "Hedefe ulaşınca ya da geçince oyun biter. İstediğin an durabilirsin.",
]

function Players({ players }: { players: HedefPlayer[] }) {
  return (
    <ol className="flex flex-col gap-1 text-sm">
      {players.map((player) => (
        <li key={player.id} className="flex justify-between gap-2">
          <span className="truncate">{player.name}</span>
          <span className="font-mono font-bold">{player.value}</span>
        </li>
      ))}
    </ol>
  )
}

export function HedefGame() {
  const { daily, error } = useDailyPuzzle("hedef")
  const storageKey = daily ? `hedef:${daily.dateKey}:${hedefPuzzleId(daily.puzzle)}` : null
  const { state, setState, ready } = useStoredState<HedefState>(storageKey, hedefInitialState)
  const [message, setMessage] = useState<string | null>(null)
  const announce = useAnnounce()

  const puzzle = daily?.puzzle
  const finished = Boolean(puzzle && ready && hedefFinished(puzzle, state))
  const resultShareRef = useCompletionFocus(Boolean(puzzle && ready), finished)

  const formatFinishAnnouncement = (nextState: HedefState) => {
    if (!puzzle) return ""
    const nextTotal = hedefTotal(puzzle, nextState)
    const nextOver = hedefOver(puzzle, nextState)
    const nextScore = hedefScore(puzzle, nextState)
    return nextTotal === puzzle.target
      ? `Tam isabet. Toplam ${nextTotal} / ${puzzle.target}. ${nextScore} puan.`
      : `${Math.abs(nextTotal - puzzle.target)} ${nextOver ? "fazla" : "eksik"}. Toplam ${nextTotal} / ${puzzle.target}. ${nextScore} puan.`
  }

  const pick = (player: PlayerOption) => {
    if (!puzzle) return
    const outcome = hedefPick(puzzle, state, { player: player.id, name: player.name })
    const nextMessage = outcome.result === "duplicate" ? "Bu oyuncu zaten seçildi." : null
    setState(outcome.state)
    if (nextMessage && nextMessage === message) {
      announce(nextMessage, "assertive")
    }
    setMessage(nextMessage)
    if (outcome.result !== "duplicate") {
      if (hedefFinished(puzzle, outcome.state)) {
        announce(formatFinishAnnouncement(outcome.state), "polite")
      } else {
        const value = hedefValue(puzzle, player.id)
        const nextTotal = hedefTotal(puzzle, outcome.state)
        const remaining = HEDEF_PICKS - outcome.state.picks.length
        announce(`${player.name}: ${value}. Toplam ${nextTotal} / ${puzzle.target}. Kalan hak: ${remaining}.`, "polite")
      }
    }
  }

  const stop = () => {
    if (!puzzle) return
    const nextState = hedefStop(puzzle, state)
    setMessage(null)
    setState(nextState)
    announce(formatFinishAnnouncement(nextState), "polite")
  }

  const total = puzzle ? hedefTotal(puzzle, state) : 0
  const score = puzzle ? hedefScore(puzzle, state) : 0
  const over = Boolean(puzzle && hedefOver(puzzle, state))

  return (
    <GameShell game="hedef" number={daily?.number} rules={RULES} finished={finished} error={error} loading={!daily || !ready}>
      {puzzle && daily && (
        <>
          <div className="text-center">
            <div className="text-xl font-extrabold">{puzzle.club.name}</div>
            <div className="text-sm text-slate-300">{HEDEF_STAT_LABELS[puzzle.stat]} · 1985/86–{STATS_LABEL} · {STATS_THROUGH}</div>
            <div className="mt-1 font-mono text-3xl font-extrabold text-cyan-300">Hedef {puzzle.target}</div>
          </div>

          <div>
            <MeterBar
              value={total}
              min={0}
              max={puzzle.target}
              label="Hedef ilerlemesi"
              valueText={
                over
                  ? `${total} / ${puzzle.target}, hedef aşıldı`
                  : `${total} / ${puzzle.target}`
              }
              status={over ? "overflow" : "normal"}
              warningLabel="Hedef aşıldı"
            />
            <div className="mt-1 flex items-center justify-between gap-2 text-sm">
              <span className="font-mono">
                <span className={`font-bold ${over ? "text-amber-300" : "text-white"}`}>{total}</span>
                <span className="text-slate-400"> / {puzzle.target}</span>
              </span>
              <GameScore score={score} max={NEW_GAMES.hedef.maxScore} />
            </div>
          </div>

          <ol className="flex flex-col gap-2">
            {Array.from({ length: HEDEF_PICKS }, (_, index) => {
              const entry = state.picks[index]
              return (
                <li
                  key={index}
                  className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 ${
                    entry ? "border-white/10 bg-slate-800/70" : "border-solid border-slate-600"
                  }`}
                >
                  <span className="w-5 font-mono text-sm text-slate-400">{index + 1}</span>
                  <span className="flex-1 min-w-0 truncate font-bold">{entry?.name ?? ""}</span>
                  {entry && <span className="font-mono font-bold text-cyan-300">{hedefValue(puzzle, entry.player)}</span>}
                </li>
              )
            })}
          </ol>

          {!finished && (
            <>
              <PlayerSearch onSelect={pick} hints="years" />
              <StatusMessage as="p" variant="alert" className="text-sm text-amber-300 text-center">
                {message}
              </StatusMessage>
              {state.picks.length > 0 && (
                <Button onClick={stop} className="bg-slate-700 hover:bg-slate-600 text-white rounded-xl">
                  Dur
                </Button>
              )}
            </>
          )}

          {finished && (
            <>
              <p className={`text-center font-bold ${total === puzzle.target ? "text-emerald-400" : "text-slate-200"}`}>
                {total === puzzle.target
                  ? "Tam isabet"
                  : `${Math.abs(total - puzzle.target)} ${over ? "fazla" : "eksik"}`}
              </p>
              <div className="glass rounded-2xl px-4 py-3">
                <div className="mb-2 text-xs text-slate-400">İlk 10</div>
                <Players players={puzzle.top} />
              </div>
              <div className="glass rounded-2xl px-4 py-3">
                <div className="mb-2 text-xs text-slate-400">Tam isabet örneği</div>
                <Players players={puzzle.combo} />
              </div>
              <ResultPanel
                game="hedef"
                dateKey={daily.dateKey}
                score={score}
                shareText={hedefShareText(puzzle, state, daily.number, `${SHARE_ORIGIN}${NEW_GAMES.hedef.path}`)}
                shareButtonRef={resultShareRef}
              />
            </>
          )}
        </>
      )}
    </GameShell>
  )
}
