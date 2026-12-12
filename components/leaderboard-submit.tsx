"use client"

import { useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { StatusMessage } from "@/components/ui/status-message"
import { FormField } from "@/components/ui/form-field"
import { CheckCircle2, Send } from "lucide-react"
import {
  submitScore,
  getStoredNickname,
  setStoredNickname,
  isAlreadySubmitted,
  markAsSubmitted,
} from "@/lib/leaderboard"
import { getDeviceId } from "@/lib/games/client"
import { getTurkeyDateKey } from "@/lib/date"
import { scrollIntoViewRespectingMotion } from "@/lib/utils"
import type { Ilk10ScoreSubmission, Ilk11ScoreSubmission } from "@/types/leaderboard"

type Ilk11Props = {
  game: "ilk11"
  submissionKey: string
  gameDate?: string
  payload: Omit<Ilk11ScoreSubmission, "game" | "device_id" | "nickname" | "game_date">
}

type Ilk10Props = {
  game: "ilk10"
  submissionKey: string
  gameDate?: string
  payload: Omit<Ilk10ScoreSubmission, "game" | "device_id" | "nickname" | "game_date">
}

type LeaderboardSubmitProps = Ilk11Props | Ilk10Props

export function LeaderboardSubmit(props: LeaderboardSubmitProps) {
  const { game, submissionKey } = props
  const [nickname, setNickname] = useState(getStoredNickname() ?? "")
  const [submitted, setSubmitted] = useState(isAlreadySubmitted(game, submissionKey))
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const gameDate = props.gameDate ?? getTurkeyDateKey()

  useEffect(() => {
    setSubmitted(isAlreadySubmitted(game, submissionKey))
    setError(null)
  }, [game, submissionKey])

  const handleSubmit = async () => {
    if (submitting) return
    const trimmed = nickname.trim()
    if (!trimmed || trimmed.length > 20) {
      setError("Rumuz 1-20 karakter olmalı")
      return
    }

    setSubmitting(true)
    setError(null)

    try {
      const deviceId = getDeviceId()
      if (props.game === "ilk11") {
        await submitScore({
          game: "ilk11",
          device_id: deviceId,
          nickname: trimmed,
          game_date: gameDate,
          ...props.payload,
        })
      } else {
        await submitScore({
          game: "ilk10",
          device_id: deviceId,
          nickname: trimmed,
          game_date: gameDate,
          ...props.payload,
        })
      }
      setStoredNickname(trimmed)
      markAsSubmitted(game, submissionKey)
      setSubmitted(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gönderme hatası")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <StatusMessage variant="status" className="flex items-center justify-center gap-2 text-emerald-400 text-sm mt-3">
        {submitted ? (
          <>
            <CheckCircle2 aria-hidden="true" className="h-4 w-4" />
            <span>Skor gönderildi!</span>
          </>
        ) : null}
      </StatusMessage>
      {!submitted && (
        <div className="mt-4 pt-4 border-t border-white/10 w-full">
          <p className="text-xs text-slate-400 text-center mb-2">Skor Tablosu</p>
          <FormField label="Rumuz" error={error}>
            {(fieldProps) => (
              <div className="flex gap-2">
                <Input
                  {...fieldProps}
                  type="text"
                  value={nickname}
                  onChange={(e) => {
                    setNickname(e.target.value)
                    if (error) setError(null)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleSubmit()
                  }}
                  onFocus={(e) => {
                    const target = e.target
                    setTimeout(() => scrollIntoViewRespectingMotion(target, { block: "center" }), 300)
                  }}
                  placeholder="Rumuz"
                  maxLength={20}
                  className={`flex-1 min-w-0 bg-slate-800/60 rounded-lg px-3 py-1.5 ${error ? "border-red-500/70 focus-visible:ring-red-400" : ""}`}
                />
                <Button
                  onClick={handleSubmit}
                  disabled={submitting || !nickname.trim()}
                  className="rounded-lg text-sm px-3 disabled:opacity-50"
                  size="sm"
                >
                  {submitting ? (
                    <span className="animate-pulse motion-reduce:animate-none">...</span>
                  ) : (
                    <>
                      <Send aria-hidden="true" className="h-3.5 w-3.5 mr-1" />
                      Gönder
                    </>
                  )}
                </Button>
              </div>
            )}
          </FormField>
        </div>
      )}
    </>
  )
}
