"use client"

import { type ReactNode, useEffect, useState } from "react"
import { BarChart3, Info } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { StatusMessage } from "@/components/ui/status-message"
import { HomeLink } from "@/components/ui/home-link"
import { PageShell } from "@/components/ui/page-shell"
import { GameLeaderboard } from "@/components/games/game-leaderboard"
import { getTurkeyDateKey } from "@/lib/date"
import { preloadPlayerIndex } from "@/lib/games/client"
import { markBoardFinished } from "@/lib/games/leaderboard"
import { NEW_GAMES } from "@/lib/games/meta"
import type { NewGameKey } from "@/lib/games/types"

type Props = {
  game: NewGameKey
  number?: number
  rules: string[]
  finished: boolean
  error?: string | null
  loading?: boolean
  // A wider column on large screens.
  wide?: boolean
  children: ReactNode
}

const iconButton =
  "glass border-white/20 text-white hover:bg-white/10 hover:border-white/30 transition-all duration-200 shadow-lg h-9 w-9"

export function GameShell({ game, number, rules, finished, error, loading, wide, children }: Props) {
  const [showRules, setShowRules] = useState(false)
  const [showLeaderboard, setShowLeaderboard] = useState(false)
  const meta = NEW_GAMES[game]
  const title = meta.title

  useEffect(() => {
    if (!meta.off) preloadPlayerIndex(meta.searchSource ?? null)
  }, [meta.off, meta.searchSource])

  useEffect(() => {
    if (finished) markBoardFinished(game, getTurkeyDateKey())
  }, [game, finished])

  return (
    <PageShell
      header={
        <header className="game-toolbar sticky top-0 z-20 flex items-center justify-between gap-2 px-3 py-2 bg-slate-950/60 backdrop-blur-sm border-b border-white/5">
          <HomeLink />
          <h1 className="font-mono font-extrabold text-lg tracking-tight truncate">
            {title}
            {number ? <span className="text-slate-400 font-bold"> #{number}</span> : null}
          </h1>
          <div className="flex gap-1.5">
            <Button variant="outline" size="icon" className={iconButton} onClick={() => setShowRules(true)} aria-label="Kurallar">
              <Info aria-hidden="true" className="h-4 w-4" />
            </Button>
            <Button
              variant="outline"
              size="icon"
              className={iconButton}
              onClick={() => setShowLeaderboard(true)}
              aria-label="Skor tablosu"
            >
              <BarChart3 aria-hidden="true" className="h-4 w-4" />
            </Button>
          </div>
        </header>
      }
      mainClassName={`w-full ${wide ? "max-w-2xl" : "max-w-md"} mx-auto px-3 py-4 gap-4`}
      dialogs={
        <>
          <Dialog open={showRules} onOpenChange={setShowRules}>
            <DialogContent className="font-mono sm:max-w-md glass rounded-2xl">
              <DialogHeader>
                <DialogTitle className="text-white text-lg">{title}</DialogTitle>
              </DialogHeader>
              <ul className="flex flex-col gap-2 text-sm text-slate-200 list-disc pl-5">
                {rules.map((rule) => (
                  <li key={rule}>{rule}</li>
                ))}
              </ul>
            </DialogContent>
          </Dialog>

          <GameLeaderboard game={game} open={showLeaderboard} onOpenChange={setShowLeaderboard} finished={finished} />
        </>
      }
    >
      <StatusMessage
        variant="status"
        className={
          NEW_GAMES[game].off
            ? "glass rounded-2xl p-6 text-center text-slate-300"
            : "glass rounded-2xl p-6 text-center"
        }
      >
        {NEW_GAMES[game].off ? (
          "Bu oyun şu an kapalı."
        ) : !error && loading ? (
          <p className="text-slate-300 animate-pulse motion-reduce:animate-none">Yükleniyor...</p>
        ) : null}
      </StatusMessage>
      <StatusMessage variant="alert" className="glass rounded-2xl p-6 text-center text-red-400 font-medium">
        {!NEW_GAMES[game].off && error ? error : null}
      </StatusMessage>
      {!NEW_GAMES[game].off && !error && !loading ? children : null}
    </PageShell>
  )
}
