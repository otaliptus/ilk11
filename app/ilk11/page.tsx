"use client"

import { useEffect, useMemo, useState } from "react"
import { Formation } from "@/components/formation"
import { DifficultySelectionModal } from "@/components/team-selection-modal"
import { GameFooter } from "@/components/ui/game-footer"
import { StatusMessage } from "@/components/ui/status-message"
import { assignPositions } from "@/lib/api"
import {
  type DailyPools,
  type Difficulty,
  type Ilk11DailyPayload,
  type Ilk11RuntimePoolFile,
  type Ilk11GameData,
  decodeIlk11DailyPayload,
  decodeIlk11RuntimePool,
  formatIlk11MatchLabel,
  getGameForDifficulty,
} from "@/lib/ilk11"
import { getTurkeyDateKey } from "@/lib/date"
import { buildIlk11PageHeading } from "@/lib/ilk11-a11y"

const BUILD_ID = process.env.NEXT_PUBLIC_BUILD_ID ?? "dev"
const EASY_POOL_URL = `/data/ilk11/easy.json?v=${encodeURIComponent(BUILD_ID)}`
const HARD_POOL_URL = `/data/ilk11/hard.json?v=${encodeURIComponent(BUILD_ID)}`

function dailyUrl(dateKey: string) {
  return `/data/daily/${dateKey}.json?v=${encodeURIComponent(BUILD_ID)}`
}

export default function Home() {
  const [dailyPayload, setDailyPayload] = useState<Ilk11DailyPayload | null>(null)
  const [dailyPools, setDailyPools] = useState<DailyPools | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [difficulty, setDifficulty] = useState<Difficulty | null>(null)
  const [gameData, setGameData] = useState<Ilk11GameData | null>(null)

  useEffect(() => {
    let isMounted = true
    const load = async () => {
      try {
        const today = getTurkeyDateKey(new Date())
        const dailyRes = await fetch(dailyUrl(today))
        if (dailyRes.ok) {
          const daily = decodeIlk11DailyPayload(await dailyRes.json(), today)
          if (isMounted) {
            setDailyPayload(daily)
            setDailyPools(null)
            setError(null)
          }
          return
        }

        const [easyRes, hardRes] = await Promise.all([
          fetch(EASY_POOL_URL),
          fetch(HARD_POOL_URL),
        ])
        if (!easyRes.ok) throw new Error(`easy.json yüklenemedi (${easyRes.status})`)
        if (!hardRes.ok) throw new Error(`hard.json yüklenemedi (${hardRes.status})`)

        const [easyPool, hardPool] = await Promise.all([
          easyRes.json() as Promise<Ilk11RuntimePoolFile>,
          hardRes.json() as Promise<Ilk11RuntimePoolFile>,
        ])
        const easyRows = decodeIlk11RuntimePool(easyPool, "easy")
        const hardRows = decodeIlk11RuntimePool(hardPool, "hard")

        if (isMounted) {
          setDailyPayload(null)
          setDailyPools({ easy: easyRows, hard: hardRows })
          setError(null)
        }
      } catch (err) {
        if (!isMounted) return
        setError(err instanceof Error ? err.message : "Bilinmeyen hata")
      }
    }
    load()
    return () => { isMounted = false }
  }, [])

  useEffect(() => {
    if (!difficulty) return
    if (dailyPayload) {
      setGameData(dailyPayload.ilk11[difficulty])
      return
    }
    if (!dailyPools) return
    try {
      const data = getGameForDifficulty(dailyPools, difficulty)
      setGameData(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Bilinmeyen hata")
    }
  }, [dailyPayload, dailyPools, difficulty])

  const selectionDescriptions = useMemo(() => {
    if (dailyPayload) {
      return {
        easy: formatIlk11MatchLabel(dailyPayload.ilk11.easy),
        hard: formatIlk11MatchLabel(dailyPayload.ilk11.hard),
      }
    }

    if (!dailyPools) return null

    try {
      return {
        easy: formatIlk11MatchLabel(getGameForDifficulty(dailyPools, "easy")),
        hard: formatIlk11MatchLabel(getGameForDifficulty(dailyPools, "hard")),
      }
    } catch {
      return null
    }
  }, [dailyPayload, dailyPools])

  const players = useMemo(() => {
    if (!gameData) return []
    return assignPositions(
      gameData.formation,
      gameData.lineup,
      gameData.lineupNumbers,
      gameData.lineupCaptains,
      gameData.lineupGoals,
      gameData.lineupAssists,
      gameData.hasColoredCards,
      gameData.lineupYellowCards,
      gameData.lineupRedCards,
      gameData.lineupCards,
      gameData.lineupSubstitutions
    )
  }, [gameData])

  const showDifficultySelection = !error && !difficulty
  const showLoading = !error && !!difficulty && !gameData

  return (
    <main
      className={
        error
          ? "min-h-screen gradient-dark text-white p-2 sm:p-4"
          : "min-h-screen gradient-dark text-white p-1 sm:p-2 flex flex-col overflow-y-auto"
      }
    >
      {!showDifficultySelection && <h1 className="sr-only">{buildIlk11PageHeading(error ? null : gameData)}</h1>}
      <StatusMessage
        variant="alert"
        className="container mx-auto flex flex-col items-center justify-center h-[calc(100vh-1rem)] sm:h-[calc(100vh-2rem)]"
      >
        {error ? (
          <div className="glass rounded-2xl p-6 text-center">
            <p className="text-red-400 font-medium">Oyun yüklenemedi: {error}</p>
          </div>
        ) : null}
      </StatusMessage>

      {!error && (
        <>
          {showDifficultySelection ? (
            <DifficultySelectionModal
              onSelect={setDifficulty}
              descriptions={selectionDescriptions}
            />
          ) : (
            <div className="w-full flex-1 flex flex-col items-center justify-center">
              <StatusMessage variant="status" className="glass rounded-2xl p-6 text-center">
                {showLoading ? (
                  <div className="animate-pulse motion-reduce:animate-none flex flex-col items-center gap-3">
                    <div className="h-8 w-8 rounded-full bg-emerald-500/30" />
                    <p className="text-slate-300">Oyun yükleniyor...</p>
                  </div>
                ) : null}
              </StatusMessage>

              {gameData && difficulty && (
                <div className="w-full flex-1 flex flex-col max-w-full sm:max-w-[80vw] md:max-w-[720px]">
                  <Formation
                    formation={gameData.formation}
                    players={players}
                    game={gameData.game}
                    team={gameData.team}
                    gameId={gameData.gameId}
                    gameDate={gameData.dateKey}
                    difficulty={difficulty}
                  />
                </div>
              )}
            </div>
          )}

          <GameFooter currentGame="ilk11" />
        </>
      )}
    </main>
  )
}
