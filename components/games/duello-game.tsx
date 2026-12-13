"use client"

import { type ReactNode, useCallback, useEffect, useId, useMemo, useRef, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { Info } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { HomeLink } from "@/components/ui/home-link"
import { Input } from "@/components/ui/input"
import { NicknameInput } from "@/components/ui/nickname-input"
import { PageShell } from "@/components/ui/page-shell"
import { StatusMessage } from "@/components/ui/status-message"
import { StatusIndicator } from "@/components/ui/status-indicator"
import { MeterBar } from "@/components/ui/meter-bar"
import { useAnnounce } from "@/components/live-announcer"
import { FormField } from "@/components/ui/form-field"
import { PlayerSearch } from "@/components/games/player-search"
import { copyText, loadIndex, preloadPlayerIndex, usePlayerIndex } from "@/lib/games/client"
import { getCountdownAnnouncement } from "@/lib/games/countdown-announce"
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
  type DuelloPickRole,
  type DuelloRound,
  type DuelloServerMessage,
  type DuelloView,
  type SeatIndex,
  duelloCode,
  duelloMode,
  duelloName,
  duelloPickRole,
  startRoomListPolling,
} from "@/lib/games/duello"
import { flagCode } from "@/lib/games/flags"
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
const ULKE_RULES = [
  "İki kişilik. Oda kurup linki gönder ya da listeden bir odaya katıl. Oyuncu olmayanlar izler.",
  "Her turda bir oyuncu gizlice bir takım, diğeri gizlice bir ülke seçer. Her yeni turda roller değişir. Rakip seçtikten sonra 30 saniye içinde seçmeyen turu kaybeder.",
  "Her takımı ve her ülkeyi maç boyunca bir kez seçebilirsin. Seçilen takımda o uyruktan oyuncu yoksa bu seçimler tekrar kullanılamaz, aynı rollerle yeniden seçilir.",
  "Her oyuncuyu maç boyunca bir kez yazabilirsin.",
  `Takım ve ülke açılınca ${DUELLO_GUESS_SECONDS} saniye içinde o takımda oynamış o uyruktan bir oyuncu yaz. Her oyuncunun turda tek tahmini var.`,
  "İlk doğru tahmin turu alır. Yanlış tahmin rakibe görünür. İkisi de bulamazsa tur geçilir.",
  `5 tur üzerinden oynanır, ${DUELLO_WINS}'te biter. Geçilen turlar sayılmaz.`,
  "Maç sırasında pes eden kaybeder.",
]
const SUPERLIG_RULE = "1985/86'dan bu yana iki takımda da en az bir Süper Lig maçı gerekir. Sözleşme tek başına yetmez."
const ULKE_RULE = "1985/86'dan bu yana seçilen takımda en az bir Süper Lig maçı ve oyuncunun ana uyruğu geçerlidir. Sözleşme tek başına yetmez."
const POOL_RULE: Record<DuelloMode, string> = {
  superlig: `${SUPERLIG_RULE} Sezonlar farklı olabilir. Örneğin Sergen Yalçın, Siirt Jetpa ile sözleşme imzaladı ama bu takımda maça çıkmadı.`,
  avrupa:
    "1992/93'ten itibaren bu 100 Avrupa kulübünden birinde oynamış oyuncular geçer, bu kulüplerdeki kariyerlerinin tamamı sayılır. Aynı sezon olması gerekmez.",
  ulke: ULKE_RULE,
}
const MODE_NAME: Record<DuelloMode, string> = { superlig: "Süper Lig", avrupa: "Avrupa", ulke: "Takım × Ülke" }
const SOURCES = {
  superlig: { players: "duello-players", teams: "teams" },
  avrupa: { players: "avrupa-players", teams: "avrupa-teams" },
  ulke: { players: "duello-players", teams: "teams", nations: "nations" },
} as const
// Süper Lig links stay as they were; other modes add &mod=.
const roomUrl = (code: string, mode: DuelloMode) => `/duello?oda=${code}${mode === "superlig" ? "" : `&mod=${mode}`}`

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
        `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/duello?oda=${code}&mod=${mode}&ulke=1`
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

  return { view, connected, error, dismissError: () => setError(null), send, offset }
}

function secondsLeftAt(deadline: number | null | undefined, offset: number, now: number): number | null {
  if (!deadline) return null
  return Math.max(0, Math.ceil((deadline - (now + offset)) / 1000))
}

function useSecondsLeft(deadline: number | null | undefined, offset: { current: number }) {
  const [left, setLeft] = useState<number | null>(() => secondsLeftAt(deadline, offset.current, Date.now()))

  useEffect(() => {
    const sync = () => {
      const next = secondsLeftAt(deadline, offset.current, Date.now())
      setLeft((prev) => (prev === next ? prev : next))
      return next
    }
    const current = sync()
    if (!deadline || current === 0) return
    const id = setInterval(() => {
      if (sync() === 0) clearInterval(id)
    }, 200)
    return () => clearInterval(id)
  }, [deadline, offset])

  return left
}

function useNames(mode: DuelloMode | null, view: DuelloView | null) {
  const viewPlayerNames = view?.playerNames
  // Pre-shard Workers and in-progress rooms may still send only player IDs.
  // Fetch the legacy index only when one of those names is actually visible.
  const [legacy, setLegacy] = useState<Map<number, string> | null>(null)
  const missing = mode === "avrupa" && (
    view?.round?.guesses.some((g) => g && !viewPlayerNames?.[g.player]) ||
    view?.last?.guesses.some((g) => g && !viewPlayerNames?.[g.player]) ||
    view?.last?.answers.some((id) => !viewPlayerNames?.[id])
  )
  useEffect(() => {
    if (!missing || legacy) return
    let cancelled = false
    loadIndex("avrupa-players").then((rows) => {
      if (!cancelled) setLegacy(new Map(rows.map(({ id, name }) => [id, name])))
    }).catch(() => {})
    return () => { cancelled = true }
  }, [missing, legacy])
  const { players } = usePlayerIndex(mode === "superlig" || mode === "ulke" ? SOURCES.superlig.players : null)
  const { players: teams } = usePlayerIndex(mode && SOURCES[mode].teams)
  const { players: nations } = usePlayerIndex(mode === "ulke" ? SOURCES.ulke.nations : null)
  const playerNames = useMemo(() => new Map((players ?? []).map((player) => [player.id, player.name])), [players])
  // Teams list old names too; the row without a hint is the current name.
  const teamNames = useMemo(() => {
    const names = new Map<number, string>()
    for (const team of teams ?? []) if (!team.hint || !names.has(team.id)) names.set(team.id, team.name)
    return names
  }, [teams])
  const nationNames = useMemo(() => new Map((nations ?? []).map((nation) => [nation.id, nation.name])), [nations])
  return {
    player: (id: number) => (mode === "avrupa" ? viewPlayerNames?.[id] ?? legacy?.get(id) : playerNames.get(id)) ?? "…",
    team: (id: number | null) => (id === null ? "?" : (teamNames.get(id) ?? "…")),
    nation: (id: number | null) => (id === null ? "?" : (nationNames.get(id) ?? "…")),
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
    <PageShell
      header={
        <header className="game-toolbar sticky top-0 z-20 flex items-center justify-between gap-2 px-3 py-2 bg-slate-950/60 backdrop-blur-sm border-b border-white/5">
          <HomeLink />
          <h1 className="font-mono font-extrabold text-lg tracking-tight truncate">Düello</h1>
          <Button
            variant="outline"
            size="icon"
            className="glass border-white/20 text-white hover:bg-white/10 hover:border-white/30 transition-all duration-200 shadow-lg h-9 w-9"
            onClick={() => setShowRules(true)}
            aria-label="Kurallar"
          >
            <Info aria-hidden="true" className="h-4 w-4" />
          </Button>
        </header>
      }
      mainClassName="w-full max-w-md mx-auto px-3 py-4 gap-4"
      dialogs={
        <Dialog open={showRules} onOpenChange={setShowRules}>
          <DialogContent className="font-mono sm:max-w-md glass rounded-2xl">
            <DialogHeader>
              <DialogTitle className="text-white text-lg">Düello</DialogTitle>
            </DialogHeader>
            <ul className="flex flex-col gap-2 text-sm text-slate-200 list-disc pl-5">
              {[...(mode === "ulke" ? ULKE_RULES : RULES), POOL_RULE[mode]].map((rule) => (
                <li key={rule}>{rule}</li>
              ))}
            </ul>
            {mode === "avrupa" && <p className="text-xs text-slate-400">Kadro verisi: FootballSquads.com</p>}
          </DialogContent>
        </Dialog>
      }
    >
      {code ? (
        <Room code={code} linkMode={linkMode} onMode={setMode} />
      ) : (
        <Start invalid={raw !== null} mode={mode} onMode={setMode} />
      )}
    </PageShell>
  )
}

const input = "px-4 py-3"
const inputInvalid = "px-4 py-3 border-red-500 focus-visible:ring-red-400"
const primary = "w-full h-11 rounded-xl font-bold disabled:opacity-50"
const secondary = "h-11 rounded-xl bg-slate-800/70 hover:bg-slate-700 border border-input text-white"

export function Start({ invalid, mode, onMode }: { invalid: boolean; mode: DuelloMode; onMode: (mode: DuelloMode) => void }) {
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
        <StatusMessage as="p" variant="alert" className="text-sm text-amber-300 text-center">
          {invalid ? "Oda kodu geçersiz." : null}
        </StatusMessage>
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-800/70 border border-input p-1">
          {(["superlig", "avrupa", "ulke"] as const).map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => onMode(option)}
              aria-pressed={mode === option}
              className={`flex min-h-12 flex-col items-center justify-center rounded-lg px-0.5 py-1 text-xs sm:text-sm font-bold leading-tight transition-colors ${
                mode === option ? "bg-emerald-700 text-white" : "text-slate-200 hover:text-white"
              }`}
            >
              <span>{MODE_NAME[option]}</span>
              {option === "ulke" && (
                <span className="mt-0.5 text-[11px] font-medium leading-tight">Süper Lig</span>
              )}
            </button>
          ))}
        </div>
        <FormField label="Adın" error={nameError}>
          {(fieldProps) => (
            <NicknameInput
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
              <Input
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
  useEffect(() => startRoomListPolling(setList), [])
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
  const announce = useAnnounce()
  const { view, connected, error, dismissError, send, offset } = useRoom(code, linkMode)
  // A Worker from before modes sends none: Süper Lig.
  const mode = view ? duelloMode(view.mode) : null
  const names = useNames(mode, view)
  const [copied, setCopied] = useState(false)
  const phaseRef = useRef<HTMLDivElement>(null)
  const prevPhaseRef = useRef<DuelloView["phase"] | null>(null)

  useEffect(() => {
    if (linkMode === "superlig" || linkMode === "ulke") preloadPlayerIndex(SOURCES.superlig.players)
    preloadPlayerIndex(SOURCES[linkMode].teams)
    if (linkMode === "ulke") preloadPlayerIndex(SOURCES.ulke.nations)
  }, [linkMode])

  useEffect(() => {
    if (mode) onMode(mode)
  }, [mode, onMode])

  useEffect(() => {
    const phase = view?.phase ?? null
    if (phase === "done" && prevPhaseRef.current !== "done" && view) {
      const winner = view.result?.winner ?? (view.score[0] > view.score[1] ? 0 : 1)
      const winnerName = view.seats[winner]?.name ?? "—"
      const loserName = view.seats[winner === 0 ? 1 : 0]?.name ?? "—"
      const resignedText = view.result?.resigned ? ` ${loserName} pes etti.` : ""
      announce(`${winnerName} kazandı.${resignedText} Skor ${view.score[0]} - ${view.score[1]}`, "polite")
    }
    prevPhaseRef.current = phase
  }, [view, announce])

  // Recover focus only if the previous action disappeared. Keep the user's
  // position when they are reading results or using a dialog.
  const phase = view?.phase
  const seat = view?.you
  const picked = seat != null && view?.round?.picked[seat]
  const guessed = seat != null && Boolean(view?.round?.guesses[seat])
  const previousSeat = useRef(seat)
  useEffect(() => {
    const playing = seat != null || previousSeat.current != null
    previousSeat.current = seat
    if (!playing || !phaseRef.current) return
    if (document.activeElement === document.body || document.activeElement === phaseRef.current) {
      const panel = phaseRef.current
      const next = panel.querySelector<HTMLElement>("input:enabled, button:enabled")
      const target = next ?? panel
      target.focus()
    }
  }, [phase, seat, picked, guessed])

  const leave = () => {
    if (view?.you !== null && view?.you !== undefined) send({ t: view.phase === "lobby" ? "stand" : "quit" })
    router.push("/duello")
  }

  const copy = async () => {
    if (await copyText(`${location.origin}${roomUrl(code, mode ?? linkMode)}`)) {
      setCopied(true)
      announce("Kopyalandı", "polite")
      setTimeout(() => setCopied(false), 2000)
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="flex items-center gap-2 font-mono text-slate-300">
          <span>
            Oda <span className="font-bold tracking-widest text-white">{code}</span>
          </span>
          {mode && <ModeTag mode={mode} />}
        </span>
        <span className="ml-auto flex items-center gap-2">
          {view && <span className="text-xs text-slate-400">İzleyici: {view.watchers}</span>}
          <Button onClick={copy} className={`${secondary} h-8 px-3 text-xs`}>
            {copied ? "Kopyalandı" : "Linki kopyala"}
          </Button>
        </span>
      </div>

      <StatusMessage as="p" variant="status" className="text-xs text-amber-300 text-center animate-pulse motion-reduce:animate-none">
        {!connected && view ? "Yeniden bağlanıyor..." : null}
      </StatusMessage>
      <StatusMessage as="p" variant="alert" className="text-sm text-red-300 text-center">
        {error}
      </StatusMessage>
      {error && (
        <Button className={secondary} onClick={() => {
          dismissError()
          phaseRef.current?.focus()
        }}>
          Hata mesajını kapat
        </Button>
      )}

      <StatusMessage variant="status" className="glass rounded-2xl p-6 text-center">
        {!view ? <p className="text-slate-300 animate-pulse motion-reduce:animate-none">Yükleniyor...</p> : null}
      </StatusMessage>
      {view && (
        <>
          <Scoreboard view={view} names={names} />
          <div
            ref={phaseRef}
            tabIndex={-1}
            role="group"
            aria-label={{
              lobby: "Oda",
              pick: mode === "ulke" ? "Takım ve ülke seçimi" : "Takım seçimi",
              guess: "Oyuncu tahmini",
              done: "Maç sonucu",
            }[view.phase]}
          >
            {view.phase === "lobby" && <Lobby view={view} send={send} />}
            {view.phase === "pick" && <Pick view={view} send={send} names={names} offset={offset} />}
            {view.phase === "guess" && <Guess view={view} send={send} names={names} offset={offset} />}
            {view.phase === "done" && <Done view={view} send={send} />}
          </div>
          <div
            role="log"
            aria-live="polite"
            aria-atomic="true"
            className={view.last ? undefined : "sr-only"}
          >
            {view.last ? <LastRound view={view} round={view.last} names={names} /> : null}
          </div>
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

type Names = {
  player: (id: number) => string
  team: (id: number | null) => string
  nation?: (id: number | null) => string
}
type Send = (message: DuelloClientMessage) => void

function pickName(names: Names, role: DuelloPickRole, id: number | null): string {
  if (role === "nation") return names.nation ? names.nation(id) : id === null ? "?" : "…"
  return names.team(id)
}

function NationLabel({ name, flagClassName = "h-3.5 w-5" }: { name: string; flagClassName?: string }) {
  const code = flagCode(name)
  return (
    <span className="inline-flex max-w-full items-center justify-center gap-1.5">
      {code && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/flags/${code}.svg`} alt="" aria-hidden="true" className={`${flagClassName} shrink-0 rounded-[2px] object-cover shadow`} />
      )}
      <span className="min-w-0 [overflow-wrap:anywhere]">{name}</span>
    </span>
  )
}

export function Scoreboard({ view, names }: { view: DuelloView; names: Names }) {
  const mode = duelloMode(view.mode)
  const isUlke = mode === "ulke"
  return (
    <div className="grid grid-cols-2 gap-2">
      {view.seats.map((seat, index) => {
        const seatIndex = index as SeatIndex
        const guess = view.round?.guesses[index]
        const usedTeams = view.used[index]
        const usedNations = isUlke ? (view.usedNations?.[index] ?? []) : []
        let status: ReactNode = null
        if (!seat) status = <span className="text-muted-foreground">Boş</span>
        else if (!seat.online) status = <span className="text-muted-foreground">Bağlı değil</span>
        else if (view.phase === "lobby") status = seat.ready ? <span className="text-emerald-400">Hazır</span> : "Bekliyor"
        else if (view.phase === "done") status = seat.ready ? <span className="text-emerald-400">Tekrar istiyor</span> : null
        else if (view.phase === "pick") {
          const role = view.round ? duelloPickRole(mode, view.round.number, seatIndex) : "team"
          const pickedLabel = isUlke ? (role === "nation" ? "Ülke seçti" : "Takım seçti") : "Seçti"
          const pickingLabel = isUlke ? (role === "nation" ? "Ülke seçiyor" : "Takım seçiyor") : "Seçiyor"
          status = view.round?.picked[index] ? <span className="text-emerald-400">{pickedLabel}</span> : pickingLabel
        } else if (guess)
          status = (
            <span className="inline-flex max-w-full items-center gap-1.5">
              <StatusIndicator
                status={guess.ok ? "correct" : "wrong"}
                variant="inline"
                size="xs"
                className={guess.ok ? "shrink-0 text-emerald-300" : "shrink-0 text-red-300"}
                glyphClassName="text-current"
              />
              <span className={guess.ok ? "truncate font-bold text-emerald-300" : "truncate text-red-300 line-through"}>
                {names.player(guess.player)}
              </span>
            </span>
          )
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
            {view.phase !== "lobby" && (usedTeams.length > 0 || usedNations.length > 0) && (
              <ul className="mt-1 w-full border-t border-white/10 pt-1.5 flex flex-col gap-0.5 text-center text-[11px] text-slate-300">
                {usedTeams.map((team) => (
                  <li key={`t-${team}`} className="truncate">
                    {names.team(team)}
                  </li>
                ))}
                {usedNations.map((nation) => (
                  <li key={`n-${nation}`} className="truncate">
                    <NationLabel name={pickName(names, "nation", nation)} flagClassName="h-2.5 w-3.5" />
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

export function Lobby({ view, send }: { view: DuelloView; send: Send }) {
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
        <button type="button" onClick={() => send({ t: "stand" })} className="text-xs text-muted-foreground hover:text-slate-300">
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
          <NicknameInput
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

export function Countdown({
  deadline,
  offset,
  total,
}: {
  deadline: number | null | undefined
  offset: { current: number }
  total: number
}) {
  const left = useSecondsLeft(deadline, offset) ?? 0
  const urgent = left <= 5
  const announce = useAnnounce()
  const prevLeftRef = useRef<number | null>(null)
  const prevDeadlineRef = useRef<number | null | undefined>(deadline)

  useEffect(() => {
    if (!deadline) {
      prevLeftRef.current = null
      prevDeadlineRef.current = deadline
      return
    }
    if (prevDeadlineRef.current !== deadline) {
      prevLeftRef.current = null
      prevDeadlineRef.current = deadline
    }
    const prevLeft = prevLeftRef.current
    prevLeftRef.current = left
    const next = getCountdownAnnouncement(prevLeft, left)
    if (next) {
      announce(next.message, next.politeness)
    }
  }, [deadline, left, announce])

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <MeterBar
          value={left}
          min={0}
          max={total}
          label="Kalan süre"
          valueText={urgent ? `${left} saniye kaldı, süre azalıyor` : `${left} saniye kaldı`}
          status={urgent ? "urgent" : "normal"}
          showWarningPill={false}
          trackClassName="h-2"
          fillClassName={urgent ? "bg-red-400 transition-[width] duration-200" : "bg-emerald-400 transition-[width] duration-200"}
          className="flex-1"
        />
        <span
          role="timer"
          aria-live="off"
          aria-label={`Kalan süre: ${left} saniye`}
          className={`w-6 text-right font-mono font-bold ${urgent ? "text-red-400" : "text-white"}`}
        >
          {left}
        </span>
      </div>
      {urgent && (
        <div className="flex justify-end">
          <StatusIndicator status="urgent" label="Son saniyeler" variant="pill" size="xs" />
        </div>
      )}
    </div>
  )
}

function Pick({ view, send, names, offset }: { view: DuelloView; send: Send; names: Names; offset: { current: number } }) {
  const round = view.round!
  const mode = duelloMode(view.mode)
  const isUlke = mode === "ulke"
  const mine = view.you === null ? null : round.teams[view.you]
  const myRole: DuelloPickRole = view.you === null ? "team" : duelloPickRole(mode, round.number, view.you)
  const oppRole: DuelloPickRole = view.you === null ? "team" : duelloPickRole(mode, round.number, view.you === 0 ? 1 : 0)
  const role0 = duelloPickRole(mode, round.number, 0)
  const role1 = duelloPickRole(mode, round.number, 1)
  const searchSource = myRole === "nation" ? SOURCES.ulke.nations : SOURCES[mode].teams
  const excludeIds = view.you === null ? undefined : myRole === "nation" ? (view.usedNations?.[view.you] ?? []) : view.used[view.you]

  return (
    <div className="glass rounded-2xl p-4 flex flex-col gap-3">
      <p className="text-center text-sm text-slate-400">Tur {round.number}</p>
      {isUlke && (
        <div className="flex flex-wrap items-center justify-center gap-1.5 text-xs">
          {view.you !== null ? (
            <>
              <span className="rounded-full bg-emerald-500/20 border border-emerald-400/40 px-2.5 py-0.5 font-bold text-emerald-200">
                {myRole === "nation" ? "Bu tur: Ülke seç" : "Bu tur: Takım seç"}
              </span>
              <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-slate-300">
                {oppRole === "nation" ? "Rakip: Ülke" : "Rakip: Takım"}
              </span>
              {round.number > 1 && (
                <span className="rounded-full bg-slate-800/80 border border-white/10 px-2 py-0.5 text-[11px] text-slate-300">
                  Roller değişti
                </span>
              )}
            </>
          ) : (
            <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-slate-200">
              {view.seats[0]?.name ?? "—"}: {role0 === "nation" ? "Ülke" : "Takım"} · {view.seats[1]?.name ?? "—"}: {role1 === "nation" ? "Ülke" : "Takım"}
            </span>
          )}
        </div>
      )}
      <div className="text-center text-sm font-bold text-emerald-400">
        <p>5 tur üzerinden, {DUELLO_WINS}&apos;te biter.</p>
        {isUlke ? (
          <>
            <p>Her turda takım ve ülke rolleri değişir.</p>
            <p>Her takım, ülke ve oyuncuyu maç boyunca bir kez kullanabilirsin.</p>
          </>
        ) : (
          <>
            <p>Her takımı maç boyunca bir kez seçebilirsin.</p>
            <p>Her oyuncuyu maç boyunca bir kez yazabilirsin.</p>
          </>
        )}
      </div>
      <StatusMessage variant="alert" className="text-sm text-amber-300 text-center">
        {view.notice ? (
          <>
            {view.rejected && (
              <p className="font-bold">
                {pickName(names, role0, view.rejected[0])} × {pickName(names, role1, view.rejected[1])}
              </p>
            )}
            <p>
              {view.notice === "same"
                ? "Aynı takım. Yeniden seçin."
                : isUlke
                  ? "Bu takımda bu uyruktan Süper Lig oyuncusu yok. Bu seçimler tekrar kullanılamaz, yeniden seçin."
                  : "İki takımda da oynamış oyuncu yok. Bu takımlar tekrar seçilemez, yeniden seçin."}
            </p>
          </>
        ) : null}
      </StatusMessage>
      {view.you === null ? (
        <p className="text-center text-sm text-slate-300">{isUlke ? "Takım ve ülke seçiliyor." : "Takımlar seçiliyor."}</p>
      ) : mine === null ? (
        <PlayerSearch
          key={myRole}
          source={searchSource}
          hints="years"
          placeholder={myRole === "nation" ? "Ülkeni seç" : "Takımını seç"}
          autoFocus="if-unfocused"
          exclude={excludeIds}
          onSelect={(pick) => send({ t: "pick", team: pick.id })}
        />
      ) : (
        <p className="text-center text-sm text-slate-300">
          Seçimin:{" "}
          <span className="font-bold text-white">
            {myRole === "nation" ? <NationLabel name={pickName(names, "nation", mine)} flagClassName="h-3 w-4" /> : names.team(mine)}
          </span>
        </p>
      )}
      {round.deadline !== null && <Countdown deadline={round.deadline} offset={offset} total={DUELLO_PICK_SECONDS} />}
    </div>
  )
}

function Guess({ view, send, names, offset }: { view: DuelloView; send: Send; names: Names; offset: { current: number } }) {
  const round = view.round!
  const deadline = round.deadline
  const [expiredDeadline, setExpiredDeadline] = useState<number | null>(null)
  const expired = !deadline || expiredDeadline === deadline || deadline <= Date.now() + offset.current
  const mine = view.you === null ? null : round.guesses[view.you]
  const mode = duelloMode(view.mode)
  const role0 = duelloPickRole(mode, round.number, 0)
  const role1 = duelloPickRole(mode, round.number, 1)
  const label0 = pickName(names, role0, round.teams[0])
  const label1 = pickName(names, role1, round.teams[1])

  useEffect(() => {
    if (!deadline) return
    const remaining = deadline - (Date.now() + offset.current)
    if (remaining <= 0) return
    const id = setTimeout(() => setExpiredDeadline(deadline), remaining)
    return () => clearTimeout(id)
  }, [deadline, offset])

  return (
    <div className="glass rounded-2xl p-4 flex flex-col gap-3">
      <p className="text-center text-sm text-slate-400">Tur {round.number}</p>
      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 text-center [overflow-wrap:anywhere]">
        <span className="font-extrabold text-lg leading-tight">
          {role0 === "nation" ? <NationLabel name={label0} /> : label0}
        </span>
        <span className="text-muted-foreground font-bold">×</span>
        <span className="font-extrabold text-lg leading-tight">
          {role1 === "nation" ? <NationLabel name={label1} /> : label1}
        </span>
      </div>
      <Countdown deadline={deadline} offset={offset} total={DUELLO_GUESS_SECONDS} />
      {view.you !== null && (
        <>
          <StatusMessage as="p" variant="alert" className="text-center text-sm text-red-400">
            {mine ? (
              <>
                Yanlış: <span className="font-bold">{names.player(mine.player)}</span>
                {mode === "superlig" && <span className="block">İki takımda da Süper Lig maçına çıkmış olmalı.</span>}
                {mode === "ulke" && (
                  <span className="block">Seçilen takımda Süper Lig maçına çıkmış bu uyruktan bir oyuncu olmalı.</span>
                )}
              </>
            ) : null}
          </StatusMessage>
          {!mine && (
            <PlayerSearch
              source={SOURCES[mode].players}
              hints={mode === "avrupa" ? "full" : "years"}
              autoFocus="if-unfocused"
              exclude={view.guessed?.[view.you]}
              disabled={expired}
              placeholder={mode === "ulke" ? "Oyuncu ara" : "İki takımda da oynayan oyuncu"}
              onSelect={(player) => send({ t: "guess", player: player.id, name: player.name })}
            />
          )}
        </>
      )}
    </div>
  )
}

function Resign({ send }: { send: Send }) {
  const [asking, setAsking] = useState(false)
  const action = useRef<HTMLButtonElement>(null)
  const cancel = () => {
    setAsking(false)
    action.current?.focus()
  }
  return (
    <div className="flex flex-col gap-2" onKeyDown={(event) => {
      if (asking && event.key === "Escape") cancel()
    }}>
      <StatusMessage className="text-sm text-center text-red-200">
        {asking ? "Pes edersen rakibin kazanacak. Emin misin?" : null}
      </StatusMessage>
      <Button
        ref={action}
        onClick={() => {
          if (!asking) return setAsking(true)
          setAsking(false)
          send({ t: "resign" })
        }}
        className={asking ? "bg-red-700 hover:bg-red-800 text-white" : "bg-red-950/40 hover:bg-red-900/50 border border-red-400 text-red-200"}
      >
        {asking ? "Evet, pes et" : "Pes et"}
      </Button>
      {asking && <Button onClick={cancel} className={secondary}>Vazgeç</Button>}
    </div>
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

export function LastRound({ view, round, names }: { view: DuelloView; round: DuelloRound; names: Names }) {
  const answersId = useId()
  const mode = duelloMode(view.mode)
  const isUlke = mode === "ulke"
  const role0 = duelloPickRole(mode, round.number, 0)
  const role1 = duelloPickRole(mode, round.number, 1)
  const seatName = (index: SeatIndex) => view.seats[index]?.name ?? "—"
  let result: string
  if (round.winner === null) result = "Kimse bulamadı"
  else if (round.reason === "pick") {
    const loser: SeatIndex = round.winner === 0 ? 1 : 0
    const loserRole = duelloPickRole(mode, round.number, loser)
    result = `${seatName(loser)} ${loserRole === "nation" ? "ülke" : "takım"} seçmedi · ${seatName(round.winner)} aldı`
  } else result = `${seatName(round.winner)} aldı`

  return (
    <div className="glass rounded-2xl p-4 flex flex-col gap-2 text-sm">
      <p className="text-xs text-slate-400 text-center">
        Tur {round.number} · {pickName(names, role0, round.teams[0])} × {pickName(names, role1, round.teams[1])}
      </p>
      <p className="text-center font-bold">{result}</p>
      {round.guesses.map((guess, index) =>
        guess ? (
          <p key={index} className="flex flex-wrap items-center justify-center gap-1.5 text-center text-xs">
            <span className="text-slate-400">{seatName(index as SeatIndex)}:</span>
            <span className={guess.ok ? "text-emerald-300 font-bold" : "text-red-300 line-through"}>
              {names.player(guess.player)}
            </span>
            <StatusIndicator
              status={guess.ok ? "correct" : "wrong"}
              variant="inline"
              size="xs"
              className={guess.ok ? "text-emerald-300" : "text-red-300"}
              glyphClassName="text-current"
            />
          </p>
        ) : null,
      )}
      {(view.mode === "superlig" || view.mode === "ulke") && round.guesses.some((guess) => guess && !guess.ok) && (
        <p className="text-center text-xs text-slate-300">{isUlke ? ULKE_RULE : SUPERLIG_RULE}</p>
      )}
      {round.answers.length > 0 && (
        <div className="mt-1">
          <p id={answersId} className="text-xs text-slate-400 mb-1">
            {isUlke ? `Geçerli oyuncular (${round.answers.length})` : `Ortak oyuncular (${round.answers.length})`}
          </p>
          <div role="region" aria-labelledby={answersId} tabIndex={0} className="max-h-32 overflow-y-auto rounded-md text-xs text-slate-200 leading-relaxed">
            <ul className="grid grid-cols-2 gap-1">
              {round.answers.map((id) => <li key={id}>{names.player(id)}</li>)}
            </ul>
          </div>
        </div>
      )}
    </div>
  )
}
