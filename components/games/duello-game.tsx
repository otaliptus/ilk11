"use client"

import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { Info } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { FormField } from "@/components/ui/form-field"
import { PlayerSearch } from "@/components/games/player-search"
import { copyText, usePlayerIndex } from "@/lib/games/client"
import {
  DUELLO_CODE,
  DUELLO_GUESS_SECONDS,
  DUELLO_NAME_MAX,
  DUELLO_PICK_SECONDS,
  DUELLO_WINS,
  type DuelloClientMessage,
  type DuelloList,
  type DuelloListing,
  type DuelloMode,
  type DuelloRound,
  type DuelloServerMessage,
  type DuelloView,
  type SeatIndex,
  duelloCode,
  duelloMode,
  duelloName,
} from "@/lib/games/duello"
import { getStoredNickname, setStoredNickname } from "@/lib/leaderboard"

const RULES = [
  "İki kişilik. Oda kurup linki gönder ya da listeden bir odaya katıl. Oyuncu olmayanlar izler.",
  "Her turda iki oyuncu da gizlice bir takım seçer. Rakip seçtikten sonra 30 saniye içinde seçmeyen turu kaybeder.",
  "Her takımı maç boyunca bir kez seçebilirsin. Ortak oyuncusu olmayan iki takım seçilirse ikisi de tekrar seçilemez.",
  "Her oyuncuyu maç boyunca bir kez yazabilirsin.",
  `Takımlar açılınca ${DUELLO_GUESS_SECONDS} saniye içinde iki takımda da oynamış bir oyuncu yaz. Her oyuncunun turda tek tahmini var.`,
  "İlk doğru tahmin turu alır. Yanlış tahmin rakibe görünür. İkisi de bulamazsa tur geçilir.",
  `5 tur üzerinden oynanır, ${DUELLO_WINS}'te biter. Geçilen turlar sayılmaz.`,
  "Maç sırasında pes eden kaybeder.",
]
const POOL_RULE: Record<DuelloMode, string> = {
  superlig: "1985/86'dan beri Süper Lig'de oynamış tüm oyuncular geçer, kariyerlerinin tamamı sayılır. Aynı sezon olması gerekmez.",
  avrupa:
    "1992/93 sonrası bu 100 Avrupa kulübünden birinde oynamış oyuncular geçer, bu kulüplerdeki kariyerlerinin tamamı sayılır. Aynı sezon olması gerekmez.",
}
const MODE_NAME: Record<DuelloMode, string> = { superlig: "Süper Lig", avrupa: "Avrupa" }
const SOURCES = {
  superlig: { players: "duello-players", teams: "teams" },
  avrupa: { players: "avrupa-players", teams: "avrupa-teams" },
} as const
// Süper Lig links stay as they were; Avrupa adds the mode.
const roomUrl = (code: string, mode: DuelloMode) => `/duello?oda=${code}${mode === "avrupa" ? "&mod=avrupa" : ""}`

const TOKEN_KEY = "duello_token"
const sitKey = (code: string) => `duello_sit:${code}`

function deviceToken(): string {
  let token = localStorage.getItem(TOKEN_KEY)
  if (!token || !/^[a-f0-9-]{36}$/.test(token)) {
    token =
      typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () => Math.floor(Math.random() * 16).toString(16))
    localStorage.setItem(TOKEN_KEY, token)
  }
  return token
}

// `mode` only sets up a new room; the room's own mode comes back in the view.
function useRoom(code: string | null, mode: DuelloMode) {
  const [view, setView] = useState<DuelloView | null>(null)
  const [connected, setConnected] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const socket = useRef<WebSocket | null>(null)
  const offset = useRef(0)

  useEffect(() => {
    if (!code) return
    let stopped = false
    let retry = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const token = deviceToken()

    const connect = () => {
      const ws = new WebSocket(
        `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/duello?oda=${code}&mod=${mode}`
      )
      socket.current = ws
      ws.onopen = () => {
        retry = 0
        setConnected(true)
        ws.send(JSON.stringify({ t: "hello", token }))
        const name = sessionStorage.getItem(sitKey(code))
        if (name) {
          sessionStorage.removeItem(sitKey(code))
          ws.send(JSON.stringify({ t: "sit", name }))
        }
      }
      ws.onmessage = (event) => {
        let message: DuelloServerMessage
        try {
          message = JSON.parse(String(event.data)) as DuelloServerMessage
        } catch {
          return
        }
        if (message.t === "state") {
          offset.current = message.view.now - Date.now()
          setView(message.view)
        } else {
          setError(message.text)
          setTimeout(() => setError(null), 3000)
        }
      }
      ws.onclose = () => {
        setConnected(false)
        if (stopped) return
        timer = setTimeout(connect, Math.min(5000, 500 * 2 ** retry++))
      }
    }

    connect()
    return () => {
      stopped = true
      clearTimeout(timer)
      socket.current?.close()
    }
  }, [code, mode])

  const send = useCallback((message: DuelloClientMessage) => {
    const ws = socket.current
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message))
  }, [])

  return { view, connected, error, send, offset }
}

function useSecondsLeft(deadline: number | null | undefined, offset: { current: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!deadline) return
    const id = setInterval(() => setNow(Date.now()), 200)
    return () => clearInterval(id)
  }, [deadline])
  if (!deadline) return null
  return Math.max(0, (deadline - (now + offset.current)) / 1000)
}

function useNames(mode: DuelloMode | null) {
  const { players } = usePlayerIndex(mode && SOURCES[mode].players)
  const { players: teams } = usePlayerIndex(mode && SOURCES[mode].teams)
  const playerNames = useMemo(() => new Map((players ?? []).map((player) => [player.id, player.name])), [players])
  // Teams list old names too; the row without a hint is the current name.
  const teamNames = useMemo(() => {
    const names = new Map<number, string>()
    for (const team of teams ?? []) if (!team.hint || !names.has(team.id)) names.set(team.id, team.name)
    return names
  }, [teams])
  return {
    player: (id: number) => playerNames.get(id) ?? "…",
    team: (id: number | null) => (id === null ? "?" : (teamNames.get(id) ?? "…")),
  }
}

export function DuelloGame() {
  const params = useSearchParams()
  const raw = params.get("oda")?.toUpperCase() ?? null
  const code = raw && DUELLO_CODE.test(raw) ? raw : null
  const linkMode = duelloMode(params.get("mod"))
  const [mode, setMode] = useState<DuelloMode>(linkMode)
  const [showRules, setShowRules] = useState(false)

  return (
    <main className="min-h-screen gradient-dark text-white flex flex-col">
      <header className="sticky top-0 z-20 flex items-center justify-between gap-2 px-3 py-2 bg-slate-950/60 backdrop-blur-sm border-b border-white/5">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/35 px-3 py-1.5 text-xs text-slate-200 hover:text-white transition-colors"
          aria-label="Ana sayfaya dön"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true" className="h-3.5 w-3.5">
            <path
              d="M15 18l-6-6 6-6"
              stroke="currentColor"
              strokeWidth="2"
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          Ana Sayfa
        </Link>
        <h1 className="font-mono font-extrabold text-lg tracking-tight truncate">Düello</h1>
        <Button
          variant="outline"
          size="icon"
          className="glass border-white/20 text-white hover:bg-white/10 hover:border-white/30 transition-all duration-200 shadow-lg h-9 w-9"
          onClick={() => setShowRules(true)}
          aria-label="Kurallar"
        >
          <Info className="h-4 w-4" />
        </Button>
      </header>

      <div className="flex-1 w-full max-w-md mx-auto px-3 py-4 flex flex-col gap-4">
        {code ? (
          <Room code={code} linkMode={linkMode} onMode={setMode} />
        ) : (
          <Start invalid={raw !== null} mode={mode} onMode={setMode} />
        )}
      </div>

      <Dialog open={showRules} onOpenChange={setShowRules}>
        <DialogContent className="font-mono sm:max-w-md glass rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-white text-lg">Düello</DialogTitle>
          </DialogHeader>
          <ul className="flex flex-col gap-2 text-sm text-slate-200 list-disc pl-5">
            {[...RULES, POOL_RULE[mode]].map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
          {mode === "avrupa" && <p className="text-xs text-slate-400">Kadro verisi: FootballSquads.com</p>}
        </DialogContent>
      </Dialog>
    </main>
  )
}

const input =
  "w-full bg-slate-800/70 border border-white/15 rounded-xl px-4 py-3 text-base text-white placeholder-slate-500 outline-none focus:outline-none focus:border-emerald-400 focus:ring-2 focus:ring-emerald-400/50 transition-all"
const inputInvalid =
  "w-full bg-slate-800/70 border border-red-500 rounded-xl px-4 py-3 text-base text-white placeholder-slate-500 outline-none focus:outline-none focus:border-red-400 focus:ring-2 focus:ring-red-400/50 transition-all"
const primary = "w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold disabled:opacity-50"
const secondary = "h-11 rounded-xl bg-slate-800/70 hover:bg-slate-700 border border-white/10 text-white"

function Start({ invalid, mode, onMode }: { invalid: boolean; mode: DuelloMode; onMode: (mode: DuelloMode) => void }) {
  const router = useRouter()
  const [name, setName] = useState("")
  const [join, setJoin] = useState("")
  const [nameError, setNameError] = useState<string | null>(null)
  const [joinError, setJoinError] = useState<string | null>(null)

  useEffect(() => setName(getStoredNickname() ?? ""), [])

  const create = () => {
    const clean = duelloName(name)
    if (!clean) {
      setNameError("Adın en az 1 karakter olmalı")
      return
    }
    setNameError(null)
    setStoredNickname(clean)
    const code = duelloCode()
    sessionStorage.setItem(sitKey(code), clean)
    router.push(roomUrl(code, mode))
  }

  const joinCode = join.trim().toUpperCase()

  const joinRoom = () => {
    if (!DUELLO_CODE.test(joinCode)) {
      setJoinError("Oda kodu 6 karakter olmalı")
      return
    }
    setJoinError(null)
    router.push(`/duello?oda=${joinCode}`)
  }

  // Joining a waiting room with a name typed in takes the free seat straight away.
  const enter = (room: DuelloListing, sit: boolean) => {
    const clean = duelloName(name)
    if (sit && clean) {
      setStoredNickname(clean)
      sessionStorage.setItem(sitKey(room.code), clean)
    }
    router.push(roomUrl(room.code, room.mode ?? "superlig"))
  }

  return (
    <>
      <div className="glass rounded-2xl p-4 flex flex-col gap-3">
        {invalid && (
          <p role="alert" className="text-sm text-amber-300 text-center">
            Oda kodu geçersiz.
          </p>
        )}
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-800/70 border border-white/10 p-1">
          {(["superlig", "avrupa"] as const).map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => onMode(option)}
              aria-pressed={mode === option}
              className={`h-9 rounded-lg text-sm font-bold transition-colors ${
                mode === option ? "bg-emerald-600 text-white" : "text-slate-300 hover:text-white"
              }`}
            >
              {MODE_NAME[option]}
            </button>
          ))}
        </div>
        <FormField label="Adın" error={nameError}>
          {(fieldProps) => (
            <input
              {...fieldProps}
              value={name}
              onChange={(event) => {
                setName(event.target.value)
                if (nameError) setNameError(null)
              }}
              onKeyDown={(event) => event.key === "Enter" && create()}
              maxLength={DUELLO_NAME_MAX}
              placeholder="Adın"
              className={nameError ? inputInvalid : input}
            />
          )}
        </FormField>
        <Button onClick={create} disabled={!duelloName(name)} className={primary}>
          Oda kur
        </Button>
        <div className="h-px bg-white/10 my-1" />
        <FormField label="Oda kodu" error={joinError}>
          {(fieldProps) => (
            <div className="flex gap-2">
              <input
                {...fieldProps}
                value={join}
                onChange={(event) => {
                  setJoin(event.target.value)
                  if (joinError) setJoinError(null)
                }}
                onKeyDown={(event) => event.key === "Enter" && joinRoom()}
                maxLength={6}
                placeholder="ODA KODU"
                className={`${joinError ? inputInvalid : input} flex-1 min-w-0 uppercase tracking-widest font-mono`}
              />
              <Button
                onClick={joinRoom}
                disabled={join.trim().length === 0}
                className={`${secondary} px-5 disabled:opacity-50`}
              >
                Katıl
              </Button>
            </div>
          )}
        </FormField>
      </div>
      <RoomList onEnter={enter} />
    </>
  )
}

function useRoomList() {
  const [list, setList] = useState<DuelloList | null>(null)
  useEffect(() => {
    let cancelled = false
    const load = () =>
      fetch(`/api/duello?liste=1&avrupa=1&t=${Date.now()}`)
        .then((res) => (res.ok ? (res.json() as Promise<DuelloList>) : null))
        .then((next) => {
          if (!cancelled && next) setList(next)
        })
        .catch(() => {})
    load()
    const id = setInterval(load, 5000)
    return () => {
      cancelled = true
      clearInterval(id)
    }
  }, [])
  return list
}

function RoomList({ onEnter }: { onEnter: (room: DuelloListing, sit: boolean) => void }) {
  const list = useRoomList()
  if (!list) return null
  const row = (room: DuelloListing, action: string, sit: boolean) => (
    <li key={room.code} className="flex items-center gap-2 px-3 py-2 border-t border-white/5 first:border-t-0">
      <ModeTag mode={room.mode ?? "superlig"} />
      <span className="flex-1 min-w-0 text-sm truncate">
        {room.live ? (
          <>
            {room.names[0] ?? "—"}{" "}
            <span className="font-mono font-bold text-emerald-400">
              {room.score[0]} - {room.score[1]}
            </span>{" "}
            {room.names[1] ?? "—"}
          </>
        ) : (
          <>{room.names[0] ?? room.names[1]} bekliyor</>
        )}
        {room.watchers > 0 && <span className="text-xs text-slate-400"> · {room.watchers} izleyici</span>}
      </span>
      <Button onClick={() => onEnter(room, sit)} className={`${secondary} h-8 px-3 text-xs`}>
        {action}
      </Button>
    </li>
  )
  if (!list.open.length && !list.live.length)
    return <p className="text-center text-xs text-slate-400">Açık ya da devam eden oda yok.</p>
  return (
    <>
      {list.open.length > 0 && (
        <section className="flex flex-col gap-1.5">
          <h2 className="text-xs font-bold text-slate-400 px-1">Açık odalar</h2>
          <ul className="glass rounded-2xl overflow-hidden">{list.open.map((room) => row(room, "Katıl", true))}</ul>
        </section>
      )}
      {list.live.length > 0 && (
        <section className="flex flex-col gap-1.5">
          <h2 className="text-xs font-bold text-slate-400 px-1">Devam eden maçlar</h2>
          <ul className="glass rounded-2xl overflow-hidden">{list.live.map((room) => row(room, "İzle", false))}</ul>
        </section>
      )}
    </>
  )
}

function ModeTag({ mode }: { mode: DuelloMode }) {
  return (
    <span className="shrink-0 rounded-md bg-white/10 px-1.5 py-0.5 font-sans text-[11px] font-bold text-slate-200">
      {MODE_NAME[mode]}
    </span>
  )
}

function Room({ code, linkMode, onMode }: { code: string; linkMode: DuelloMode; onMode: (mode: DuelloMode) => void }) {
  const router = useRouter()
  const { view, connected, error, send, offset } = useRoom(code, linkMode)
  // A Worker from before modes sends none: Süper Lig.
  const mode = view ? duelloMode(view.mode) : null
  const names = useNames(mode)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (mode) onMode(mode)
  }, [mode, onMode])

  const leave = () => {
    if (view?.you !== null && view?.you !== undefined) send({ t: view.phase === "lobby" ? "stand" : "quit" })
    router.push("/duello")
  }

  const copy = async () => {
    if (await copyText(`${location.origin}${roomUrl(code, mode ?? linkMode)}`)) {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }
  }

  return (
    <>
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="flex items-center gap-2 font-mono text-slate-300">
          <span>
            Oda <span className="font-bold tracking-widest text-white">{code}</span>
          </span>
          {mode && <ModeTag mode={mode} />}
        </span>
        <span className="flex items-center gap-2">
          {view && <span className="text-xs text-slate-400">İzleyici: {view.watchers}</span>}
          <Button onClick={copy} className={`${secondary} h-8 px-3 text-xs`}>
            {copied ? "Kopyalandı" : "Linki kopyala"}
          </Button>
        </span>
      </div>

      {!connected && <p className="text-xs text-amber-300 text-center animate-pulse">Bağlanıyor...</p>}
      {error && <p className="text-sm text-red-400 text-center">{error}</p>}

      {!view ? (
        <div className="glass rounded-2xl p-6 text-center">
          <p className="text-slate-300 animate-pulse">Yükleniyor...</p>
        </div>
      ) : (
        <>
          <Scoreboard view={view} names={names} />
          {view.phase === "lobby" && <Lobby view={view} send={send} />}
          {view.phase === "pick" && <Pick view={view} send={send} names={names} offset={offset} />}
          {view.phase === "guess" && <Guess view={view} send={send} names={names} offset={offset} />}
          {view.phase === "done" && <Done view={view} send={send} />}
          {view.last && <LastRound view={view} round={view.last} names={names} />}
          {view.you !== null && (view.phase === "pick" || view.phase === "guess") ? (
            <Resign send={send} />
          ) : (
            <Button onClick={leave} className={`${secondary} w-full`}>
              Odadan çık
            </Button>
          )}
        </>
      )}
    </>
  )
}

type Names = ReturnType<typeof useNames>
type Send = (message: DuelloClientMessage) => void

function Scoreboard({ view, names }: { view: DuelloView; names: Names }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {view.seats.map((seat, index) => {
        const guess = view.round?.guesses[index]
        let status: ReactNode = null
        if (!seat) status = <span className="text-slate-500">Boş</span>
        else if (!seat.online) status = <span className="text-slate-500">Bağlı değil</span>
        else if (view.phase === "lobby") status = seat.ready ? <span className="text-emerald-400">Hazır</span> : "Bekliyor"
        else if (view.phase === "done") status = seat.ready ? <span className="text-emerald-400">Tekrar istiyor</span> : null
        else if (view.phase === "pick")
          status = view.round?.picked[index] ? <span className="text-emerald-400">Seçti</span> : "Seçiyor"
        else if (guess) status = <span className="text-red-400 line-through">{names.player(guess.player)}</span>
        return (
          <div
            key={index}
            className={`glass rounded-2xl px-3 py-2.5 flex flex-col items-center gap-0.5 shadow-md shadow-black/20 ${
              view.you === index ? "ring-1 ring-emerald-500/50" : ""
            }`}
          >
            <span className="text-sm font-bold truncate max-w-full">
              {seat?.name ?? "—"}
              {view.you === index && <span className="text-slate-400 font-normal"> (sen)</span>}
            </span>
            <span className="font-mono text-3xl font-extrabold">{view.score[index]}</span>
            <span className="text-xs text-slate-300 truncate max-w-full min-h-4">{status}</span>
            {view.phase !== "lobby" && view.used[index].length > 0 && (
              <ul className="mt-1 w-full border-t border-white/10 pt-1.5 flex flex-col gap-0.5 text-center text-[11px] text-slate-300">
                {view.used[index].map((team) => (
                  <li key={team} className="truncate">
                    {names.team(team)}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )
      })}
    </div>
  )
}

function Lobby({ view, send }: { view: DuelloView; send: Send }) {
  const [name, setName] = useState("")
  const [nameError, setNameError] = useState<string | null>(null)
  useEffect(() => setName(getStoredNickname() ?? ""), [])

  if (view.you !== null) {
    const ready = view.seats[view.you]?.ready
    const other = view.seats[view.you === 0 ? 1 : 0]
    return (
      <div className="glass rounded-2xl p-4 flex flex-col gap-3 text-center">
        {!other && <p className="text-sm text-slate-300">Rakip bekleniyor. Linki gönder.</p>}
        <Button onClick={() => send({ t: "ready", on: !ready })} className={ready ? `${secondary} w-full` : primary}>
          {ready ? "Hazır değilim" : "Hazırım"}
        </Button>
        <button type="button" onClick={() => send({ t: "stand" })} className="text-xs text-slate-500 hover:text-slate-300">
          İzleyici ol
        </button>
      </div>
    )
  }

  const open = view.seats.some((seat) => !seat || !seat.online)
  if (!open) return <div className="glass rounded-2xl p-4 text-center text-sm text-slate-300">İzliyorsun.</div>

  const sit = () => {
    const clean = duelloName(name)
    if (!clean) {
      setNameError("Adın en az 1 karakter olmalı")
      return
    }
    setNameError(null)
    setStoredNickname(clean)
    send({ t: "sit", name: clean })
  }

  return (
    <div className="glass rounded-2xl p-4 flex flex-col gap-3">
      <FormField label="Adın" error={nameError}>
        {(fieldProps) => (
          <input
            {...fieldProps}
            value={name}
            onChange={(event) => {
              setName(event.target.value)
              if (nameError) setNameError(null)
            }}
            onKeyDown={(event) => event.key === "Enter" && sit()}
            maxLength={DUELLO_NAME_MAX}
            placeholder="Adın"
            className={nameError ? inputInvalid : input}
          />
        )}
      </FormField>
      <Button onClick={sit} disabled={!duelloName(name)} className={primary}>
        Oyuncu ol
      </Button>
    </div>
  )
}

function Countdown({ left, total }: { left: number; total: number }) {
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1 h-2 rounded-full bg-slate-700/60 overflow-hidden">
        <div
          className={`h-full rounded-full transition-[width] duration-200 ${left <= 5 ? "bg-red-500" : "bg-emerald-500"}`}
          style={{ width: `${Math.min(100, (left / total) * 100)}%` }}
        />
      </div>
      <span className={`w-6 text-right font-mono font-bold ${left <= 5 ? "text-red-400" : "text-white"}`}>{Math.ceil(left)}</span>
    </div>
  )
}

function Pick({ view, send, names, offset }: { view: DuelloView; send: Send; names: Names; offset: { current: number } }) {
  const round = view.round!
  const left = useSecondsLeft(round.deadline, offset)
  const mine = view.you === null ? null : round.teams[view.you]

  return (
    <div className="glass rounded-2xl p-4 flex flex-col gap-3">
      <p className="text-center text-sm text-slate-400">Tur {round.number}</p>
      <div className="text-center text-sm font-bold text-emerald-400">
        <p>5 tur üzerinden, {DUELLO_WINS}&apos;te biter.</p>
        <p>Her takımı maç boyunca bir kez seçebilirsin.</p>
        <p>Her oyuncuyu maç boyunca bir kez yazabilirsin.</p>
      </div>
      {view.notice && (
        <div className="text-sm text-amber-300 text-center">
          {view.rejected && (
            <p className="font-bold">
              {names.team(view.rejected[0])} × {names.team(view.rejected[1])}
            </p>
          )}
          <p>{view.notice === "same" ? "Aynı takım. Yeniden seçin." : "İki takımda da oynamış oyuncu yok. Bu takımlar tekrar seçilemez, yeniden seçin."}</p>
        </div>
      )}
      {view.you === null ? (
        <p className="text-center text-sm text-slate-300">Takımlar seçiliyor.</p>
      ) : mine === null ? (
        <PlayerSearch
          source={SOURCES[duelloMode(view.mode)].teams}
          hints="years"
          placeholder="Takımını seç"
          exclude={view.used[view.you]}
          onSelect={(team) => send({ t: "pick", team: team.id })}
        />
      ) : (
        <p className="text-center text-sm text-slate-300">
          Seçimin: <span className="font-bold text-white">{names.team(mine)}</span>
        </p>
      )}
      {left !== null && <Countdown left={left} total={DUELLO_PICK_SECONDS} />}
    </div>
  )
}

function Guess({ view, send, names, offset }: { view: DuelloView; send: Send; names: Names; offset: { current: number } }) {
  const round = view.round!
  const left = useSecondsLeft(round.deadline, offset) ?? 0
  const mine = view.you === null ? null : round.guesses[view.you]
  const mode = duelloMode(view.mode)

  return (
    <div className="glass rounded-2xl p-4 flex flex-col gap-3">
      <p className="text-center text-sm text-slate-400">Tur {round.number}</p>
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-center">
        <span className="font-extrabold text-lg leading-tight">{names.team(round.teams[0])}</span>
        <span className="text-slate-500 font-bold">×</span>
        <span className="font-extrabold text-lg leading-tight">{names.team(round.teams[1])}</span>
      </div>
      <Countdown left={left} total={DUELLO_GUESS_SECONDS} />
      {view.you !== null &&
        (mine ? (
          <p className="text-center text-sm text-red-400">
            Yanlış: <span className="font-bold">{names.player(mine.player)}</span>
          </p>
        ) : (
          <PlayerSearch
            source={SOURCES[mode].players}
            hints={mode === "avrupa" ? "full" : "years"}
            autoFocus
            exclude={view.guessed?.[view.you]}
            disabled={left <= 0}
            placeholder="İki takımda da oynayan oyuncu"
            onSelect={(player) => send({ t: "guess", player: player.id })}
          />
        ))}
    </div>
  )
}

// Two taps: the first asks again for 3 seconds.
function Resign({ send }: { send: Send }) {
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    if (!asking) return
    const id = setTimeout(() => setAsking(false), 3000)
    return () => clearTimeout(id)
  }, [asking])
  return (
    <Button
      onClick={() => (asking ? send({ t: "resign" }) : setAsking(true))}
      className={`w-full h-11 rounded-xl font-bold border ${
        asking
          ? "bg-red-600 hover:bg-red-500 border-red-400 text-white"
          : "bg-red-950/40 hover:bg-red-900/50 border-red-500/50 text-red-300"
      }`}
    >
      {asking ? "Emin misin? Tekrar bas" : "Pes et"}
    </Button>
  )
}

function Done({ view, send }: { view: DuelloView; send: Send }) {
  const winner = view.result?.winner ?? (view.score[0] > view.score[1] ? 0 : 1)
  const ready = view.you !== null && view.seats[view.you]?.ready
  return (
    <div className="glass rounded-2xl p-4 flex flex-col gap-3 text-center">
      <p className="text-lg font-extrabold text-emerald-400">{view.seats[winner]?.name ?? "—"} kazandı</p>
      {view.result?.resigned && (
        <p className="text-sm text-slate-300">{view.seats[winner === 0 ? 1 : 0]?.name ?? "—"} pes etti</p>
      )}
      <p className="font-mono text-2xl font-bold">
        {view.score[0]} - {view.score[1]}
      </p>
      {view.you !== null && (
        <Button onClick={() => send({ t: "ready", on: !ready })} className={ready ? `${secondary} w-full` : primary}>
          {ready ? "Vazgeç" : "Tekrar oyna"}
        </Button>
      )}
    </div>
  )
}

function LastRound({ view, round, names }: { view: DuelloView; round: DuelloRound; names: Names }) {
  const seatName = (index: SeatIndex) => view.seats[index]?.name ?? "—"
  let result: string
  if (round.winner === null) result = "Kimse bulamadı"
  else if (round.reason === "pick")
    result = `${seatName(round.winner === 0 ? 1 : 0)} takım seçmedi · ${seatName(round.winner)} aldı`
  else result = `${seatName(round.winner)} aldı`

  return (
    <div className="glass rounded-2xl p-4 flex flex-col gap-2 text-sm">
      <p className="text-xs text-slate-400 text-center">
        Tur {round.number} · {names.team(round.teams[0])} × {names.team(round.teams[1])}
      </p>
      <p className="text-center font-bold">{result}</p>
      {round.guesses.map((guess, index) =>
        guess ? (
          <p key={index} className="text-center text-xs">
            <span className="text-slate-400">{seatName(index as SeatIndex)}: </span>
            <span className={guess.ok ? "text-emerald-400 font-bold" : "text-red-400 line-through"}>
              {names.player(guess.player)}
            </span>
          </p>
        ) : null,
      )}
      {round.answers.length > 0 && (
        <div className="mt-1">
          <p className="text-xs text-slate-400 mb-1">Ortak oyuncular ({round.answers.length})</p>
          <p className="max-h-32 overflow-y-auto text-xs text-slate-200 leading-relaxed">
            {round.answers.map((id) => names.player(id)).join(", ")}
          </p>
        </div>
      )}
    </div>
  )
}
