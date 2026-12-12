"use client"

import { useEffect, useState } from "react"
import { CheckCircle2, Copy, Send } from "lucide-react"
import { Button } from "@/components/ui/button"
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
}

export function ResultPanel({ game, dateKey, score, shareText, leaderboardDisabledMessage }: Props) {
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
      setTimeout(() => setCopied(false), 2000)
    }
  }

  const submit = async () => {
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
      <Button onClick={copy} className="bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl">
        {copied ? <CheckCircle2 className="h-4 w-4 mr-2" /> : <Copy className="h-4 w-4 mr-2" />}
        {copied ? "Kopyalandı" : "Paylaş"}
      </Button>
      {leaderboardDisabledMessage ? (
        <p className="pt-3 border-t border-white/10 text-xs text-slate-400 text-center">
          {leaderboardDisabledMessage}
        </p>
      ) : submitted ? (
        <div className="flex items-center justify-center gap-2 text-emerald-400 text-sm">
          <CheckCircle2 className="h-4 w-4" />
          Skor gönderildi
        </div>
      ) : (
        <div className="pt-3 border-t border-white/10">
          <FormField label="Rumuz" error={error}>
            {(fieldProps) => (
              <div className="flex gap-2">
                <input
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
                  className={`flex-1 min-w-0 bg-slate-800/60 border rounded-lg px-3 py-1.5 text-base text-white placeholder-slate-500 focus:outline-none focus:ring-2 transition-all ${
                    error
                      ? "border-red-500/70 focus:border-red-400 focus:ring-red-400/50"
                      : "border-white/10 focus:border-emerald-400 focus:ring-emerald-400/50"
                  }`}
                />
                <Button
                  onClick={submit}
                  disabled={submitting || !nickname.trim()}
                  size="sm"
                  className="bg-slate-700 hover:bg-slate-600 text-white rounded-lg text-sm px-3 disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5 mr-1" />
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
