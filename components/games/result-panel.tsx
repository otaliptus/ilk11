"use client"

import { type Ref, useEffect, useState } from "react"
import { CheckCircle2, Copy, Send } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { StatusMessage } from "@/components/ui/status-message"
import { useAnnounce } from "@/components/live-announcer"
import { FormField } from "@/components/ui/form-field"
import { copyText, getDeviceId } from "@/lib/games/client"
import { isGameScoreSubmitted, markGameScoreSubmitted, submitGameScore } from "@/lib/games/leaderboard"
import { getStoredNickname, setStoredNickname } from "@/lib/leaderboard"
import type { NewGameKey } from "@/lib/games/types"

type Props = {
  game: NewGameKey
  dateKey: string
  score: number
  shareText: string
  leaderboardDisabledMessage?: string
  shareButtonRef?: Ref<HTMLButtonElement>
}

export function ResultPanel({ game, dateKey, score, shareText, leaderboardDisabledMessage, shareButtonRef }: Props) {
  const announce = useAnnounce()
  const [copied, setCopied] = useState(false)
  const [nickname, setNickname] = useState("")
  const [submitted, setSubmitted] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setNickname(getStoredNickname() ?? "")
    setSubmitted(isGameScoreSubmitted(game, dateKey))
  }, [game, dateKey])

  const copy = async () => {
    if (await copyText(shareText)) {
      setCopied(true)
      announce("Kopyalandı", "polite")
      setTimeout(() => setCopied(false), 2000)
    }
  }

  const submit = async () => {
    if (submitting) return
    const trimmed = nickname.trim()
    if (!trimmed || trimmed.length > 20) {
      setError("Rumuz 1-20 karakter olmalı")
      return
    }
    setSubmitting(true)
    setError(null)
    try {
      await submitGameScore({ game, game_date: dateKey, device_id: getDeviceId(), nickname: trimmed, score })
      setStoredNickname(trimmed)
      markGameScoreSubmitted(game, dateKey)
      setSubmitted(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gönderme hatası")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="w-full flex flex-col gap-3">
      <pre className="whitespace-pre-wrap break-words text-sm text-center text-white/90 bg-slate-800/50 p-3 rounded-xl border border-white/10 font-mono">
        {shareText}
      </pre>
      <Button ref={shareButtonRef} onClick={copy} className="rounded-xl">
        {copied ? <CheckCircle2 aria-hidden="true" className="h-4 w-4 mr-2" /> : <Copy aria-hidden="true" className="h-4 w-4 mr-2" />}
        {copied ? "Kopyalandı" : "Paylaş"}
      </Button>
      <StatusMessage variant="status" className="flex items-center justify-center gap-2 text-emerald-400 text-sm">
        {!leaderboardDisabledMessage && submitted ? (
          <>
            <CheckCircle2 aria-hidden="true" className="h-4 w-4" />
            Skor gönderildi
          </>
        ) : null}
      </StatusMessage>
      {leaderboardDisabledMessage ? (
        <p className="pt-3 border-t border-white/10 text-xs text-slate-400 text-center">
          {leaderboardDisabledMessage}
        </p>
      ) : !submitted && (
        <div className="pt-3 border-t border-white/10">
          <FormField label="Rumuz" error={error}>
            {(fieldProps) => (
              <div className="flex gap-2">
                <Input
                  {...fieldProps}
                  type="text"
                  value={nickname}
                  onChange={(event) => {
                    setNickname(event.target.value)
                    if (error) setError(null)
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") submit()
                  }}
                  placeholder="Rumuz"
                  maxLength={20}
                  className={`flex-1 min-w-0 bg-slate-800/60 rounded-lg px-3 py-1.5 ${error ? "border-red-500/70 focus-visible:ring-red-400" : ""}`}
                />
                <Button
                  onClick={submit}
                  disabled={submitting || !nickname.trim()}
                  size="sm"
                  className="bg-slate-700 hover:bg-slate-600 text-white rounded-lg text-sm px-3 disabled:opacity-50"
                >
                  <Send aria-hidden="true" className="h-3.5 w-3.5 mr-1" />
                  Skoru Gönder
                </Button>
              </div>
            )}
          </FormField>
        </div>
      )}
    </div>
  )
}
