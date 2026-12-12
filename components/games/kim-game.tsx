"use client"

import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Flag } from "@/components/games/flag"
import { GameShell } from "@/components/games/game-shell"
import { Button } from "@/components/ui/button"
import { StatusIndicator, type StatusKind } from "@/components/ui/status-indicator"
import { StatusMessage } from "@/components/ui/status-message"
import { useAnnounce } from "@/components/live-announcer"
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { PlayerSearch } from "@/components/games/player-search"
import { ResultPanel } from "@/components/games/result-panel"
import { type PlayerOption, useDailyPuzzle, useStoredState } from "@/lib/games/client"
import { useCompletionFocus } from "@/lib/games/use-focus-return"
import {
  KIM_GROUPS,
  KIM_GUESSES,
  type KimArrow,
  type KimMarks,
  type KimPlayerMeta,
  type KimPlayerShard,
  type KimPlayers,
  type KimRow,
  type KimState,
  kimFinished,
  kimGiveUp,
  kimGuess,
  kimInitialState,
  kimLine,
  kimMarks,
  kimPlayerShard,
  kimPuzzleId,
  kimRow,
  kimScore,
  kimSeasonLabel,
  kimShareText,
  kimSolved,
} from "@/lib/games/kim"
import { NEW_GAMES, SHARE_ORIGIN } from "@/lib/games/meta"

const BUILD_ID = process.env.NEXT_PUBLIC_BUILD_ID ?? "dev"

const RULES = [
  `Gizli Süper Lig oyuncusunu bul. ${KIM_GUESSES} hakkın var.`,
  "Her tahminde oyuncunun uyruğu, mevkisi (kaleci, defans, orta saha, forvet), gizli oyuncuyla ortak kulüpleri, ilk ve son Süper Lig sezonu, Süper Lig'de oynadığı takım sayısı, golü ve maçı gösterilir.",
  "Yeşil aynı demek. ↑ gizli oyuncununki daha yüksek ya da daha geç, ↓ daha düşük ya da daha erken.",
  "1985/86'dan bu yana Süper Lig maçına çıkmış herkesi tahmin edebilirsin. Son sezon, takım sayısı, gol ve maç toplamları 2025/26 sonuna kadardır.",
  "Gizli oyuncunun ilk Süper Lig sezonu 2001/02 ya da sonrası.",
]

const ARROWS: Record<KimArrow, string> = { up: "↑", down: "↓", equal: "" }

const ARROW_LABELS: Record<KimArrow, string> = {
  up: "daha yüksek",
  down: "daha düşük",
  equal: "doğru",
}

const TONE_LABELS: Record<"hit" | "near" | "miss", string> = {
  hit: "doğru",
  near: "kısmi eşleşme",
  miss: "yanlış",
}

const KIM_PLAYERS_BASE = "/data/games/kim-players"
let kimMetaCache: KimPlayerMeta | null = null
let kimMetaPromise: Promise<KimPlayerMeta> | null = null
const kimShardCache = new Map<number, KimPlayerShard>()
const kimShardPromises = new Map<number, Promise<KimPlayerShard>>()

export function resetKimPlayerCache() {
  kimMetaCache = null
  kimMetaPromise = null
  kimShardCache.clear()
  kimShardPromises.clear()
}

function loadKimMeta(): Promise<KimPlayerMeta> {
  if (kimMetaCache) return Promise.resolve(kimMetaCache)
  if (!kimMetaPromise) {
    kimMetaPromise = fetch(`${KIM_PLAYERS_BASE}/meta.json?v=${encodeURIComponent(BUILD_ID)}`)
      .then((res) => {
        if (!res.ok) throw new Error(`Oyun yüklenemedi (${res.status})`)
        return res.json() as Promise<KimPlayerMeta>
      })
      .then((data) => {
        kimMetaCache = data
        return data
      })
      .catch((err) => {
        kimMetaPromise = null
        throw err
      })
  }
  return kimMetaPromise
}

function loadKimShard(bucket: number): Promise<KimPlayerShard> {
  const cached = kimShardCache.get(bucket)
  if (cached) return Promise.resolve(cached)
  let promise = kimShardPromises.get(bucket)
  if (!promise) {
    promise = fetch(`${KIM_PLAYERS_BASE}/${bucket}.json?v=${encodeURIComponent(BUILD_ID)}`)
      .then((res) => {
        if (!res.ok) throw new Error(`Oyun yüklenemedi (${res.status})`)
        return res.json() as Promise<KimPlayerShard>
      })
      .then((data) => {
        kimShardCache.set(bucket, data)
        return data
      })
      .catch((err) => {
        kimShardPromises.delete(bucket)
        throw err
      })
    kimShardPromises.set(bucket, promise)
  }
  return promise
}

export async function loadKimPlayersForIds(ids: number[]): Promise<{
  meta: KimPlayerMeta
  shards: Map<number, KimPlayerShard>
  players: KimPlayers
}> {
  const buckets = [...new Set(ids.map(kimPlayerShard))].sort((a, b) => a - b)
  const [meta, ...loaded] = await Promise.all([
    loadKimMeta(),
    ...buckets.map(async (bucket) => [bucket, await loadKimShard(bucket)] as const),
  ])
  const shards = new Map<number, KimPlayerShard>()
  const merged: Record<string, number[]> = {}
  for (const [bucket, data] of loaded) {
    shards.set(bucket, data)
    Object.assign(merged, data)
  }
  return { meta, shards, players: { nats: meta.nats, players: merged } }
}

function useKimPlayers(guessIds: number[], ready: boolean) {
  const [meta, setMeta] = useState<KimPlayerMeta | null>(() => kimMetaCache)
  const [shards, setShards] = useState<Map<number, KimPlayerShard>>(() => new Map(kimShardCache))
  const [error, setError] = useState<string | null>(null)

  const requiredBuckets = useMemo(() => [...new Set(guessIds.map(kimPlayerShard))].sort((a, b) => a - b), [guessIds])
  const bucketKey = requiredBuckets.join(",")
  const allGuessesLoaded =
    requiredBuckets.length === 0 || (meta !== null && requiredBuckets.every((bucket) => shards.has(bucket)))

  useEffect(() => {
    if (!ready || requiredBuckets.length === 0) return
    const missing = requiredBuckets.filter((bucket) => !shards.has(bucket))
    if (meta && missing.length === 0) return
    let cancelled = false
    loadKimPlayersForIds(guessIds)
      .then(({ meta: loadedMeta, shards: loadedShards }) => {
        if (cancelled) return
        setMeta(loadedMeta)
        setShards((prev) => {
          const next = new Map(prev)
          for (const [bucket, data] of loadedShards) next.set(bucket, data)
          return next
        })
        setError(null)
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Oyun yüklenemedi")
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, bucketKey])

  const ensurePlayer = useCallback(async (id: number): Promise<KimPlayers> => {
    const bucket = kimPlayerShard(id)
    const { meta: loadedMeta, shards: loadedShards, players: loadedPlayers } = await loadKimPlayersForIds([id])
    const loadedShard = loadedShards.get(bucket)!
    setMeta(loadedMeta)
    setShards((prev) => {
      if (prev.get(bucket) === loadedShard) return prev
      const next = new Map(prev)
      next.set(bucket, loadedShard)
      return next
    })
    return loadedPlayers
  }, [])

  const players = useMemo<KimPlayers | null>(() => {
    if (!meta) return null
    const merged: Record<string, number[]> = {}
    for (const shard of shards.values()) Object.assign(merged, shard)
    return { nats: meta.nats, players: merged }
  }, [meta, shards])

  return { players, allGuessesLoaded, error, ensurePlayer }
}

const CELL_STATUS: Record<"hit" | "near" | "miss", StatusKind> = {
  hit: "correct",
  near: "near",
  miss: "absent",
}

const CELL_TONE_CLASSES: Record<"hit" | "near" | "miss", string> = {
  hit: "bg-emerald-700/80 border border-solid border-emerald-300/80",
  near: "bg-amber-700/80 border border-dashed border-amber-200/90",
  miss: "bg-slate-700/60 border border-solid border-slate-500/70",
}

const CELL_LABEL_CLASSES: Record<"hit" | "near" | "miss", string> = {
  hit: "text-emerald-100/90",
  near: "text-amber-100/90",
  miss: "text-slate-300",
}

function Cell({
  tone,
  title,
  srStatus,
  className = "",
  children,
}: {
  tone: "hit" | "near" | "miss"
  title?: string
  srStatus?: string
  className?: string
  children: ReactNode
}) {
  const status = CELL_STATUS[tone]
  return (
    <div
      title={title}
      className={`relative flex min-h-[2.75rem] min-w-0 flex-wrap items-center justify-center rounded-lg px-1 pt-2.5 pb-1 text-center text-xs font-bold leading-tight break-words ${CELL_TONE_CLASSES[tone]} ${className}`}
    >
      {children}
      <StatusIndicator status={status} label={srStatus} variant="corner" size="xxs" />
    </div>
  )
}

function MobileStatTile({
  label,
  tone,
  title,
  srStatus,
  spanClass,
  valueClass = "text-[11px]",
  children,
}: {
  label: string
  tone: "hit" | "near" | "miss"
  title?: string
  srStatus?: string
  spanClass: string
  valueClass?: string
  children: ReactNode
}) {
  const status = CELL_STATUS[tone]
  return (
    <div
      title={title}
      className={`${spanClass} relative flex min-h-[4rem] min-w-0 flex-col items-center justify-between rounded-xl px-1 pt-2 pb-2 text-center ${CELL_TONE_CLASSES[tone]}`}
    >
      <dt className={`w-full pr-2 text-[10px] font-medium leading-tight break-words ${CELL_LABEL_CLASSES[tone]}`}>
        {label}
      </dt>
      <dd className={`mt-1 flex w-full flex-wrap items-center justify-center gap-0.5 font-bold leading-tight text-white break-words ${valueClass}`}>
        {children}
        <StatusIndicator status={status} label={srStatus} variant="corner" size="xxs" />
      </dd>
    </div>
  )
}

export function KimGuessCard({ name, row, mark }: { name: string; row: KimRow; mark: KimMarks }) {
  const tone = (ok: boolean): "hit" | "miss" => (ok || mark.correct ? "hit" : "miss")
  const natTone = tone(mark.nat)
  const groupTone = tone(mark.group)
  const clubsTone: "hit" | "near" | "miss" = mark.correct ? "hit" : mark.clubs.length > 0 ? "near" : "miss"

  const renderNumber = (value: string, arrow: KimArrow) => (
    <>
      <span>{value}</span>
      {ARROWS[arrow] && (
        <span aria-hidden="true" className="text-xs leading-none">
          {ARROWS[arrow]}
        </span>
      )}
    </>
  )

  return (
    <article className="rounded-2xl border border-white/10 bg-slate-900/75 p-2.5">
      <h2 className="mb-2.5 px-0.5 text-sm font-bold text-white break-words">{name}</h2>
      <dl className="grid grid-cols-12 gap-1.5">
        <MobileStatTile
          label="Uyruk"
          tone={natTone}
          title={row.nat}
          srStatus={TONE_LABELS[natTone]}
          spanClass="col-span-3"
        >
          <Flag country={row.nat} className="h-3.5 w-5" />
        </MobileStatTile>
        <MobileStatTile
          label="Mevki"
          tone={groupTone}
          srStatus={TONE_LABELS[groupTone]}
          spanClass="col-span-3"
        >
          {KIM_GROUPS[row.group]}
        </MobileStatTile>
        <MobileStatTile
          label="İlk sezon"
          tone={tone(mark.first === "equal")}
          srStatus={mark.correct ? TONE_LABELS.hit : ARROW_LABELS[mark.first]}
          spanClass="col-span-3"
        >
          {renderNumber(kimSeasonLabel(row.first), mark.first)}
        </MobileStatTile>
        <MobileStatTile
          label="Son sezon"
          tone={tone(mark.last === "equal")}
          srStatus={mark.correct ? TONE_LABELS.hit : ARROW_LABELS[mark.last]}
          spanClass="col-span-3"
        >
          {renderNumber(kimSeasonLabel(row.last, "last"), mark.last)}
        </MobileStatTile>
        <MobileStatTile
          label="Takım sayısı"
          tone={tone(mark.teams === "equal")}
          srStatus={mark.correct ? TONE_LABELS.hit : ARROW_LABELS[mark.teams]}
          spanClass="col-span-4"
          valueClass="text-sm"
        >
          {renderNumber(String(row.clubs.length), mark.teams)}
        </MobileStatTile>
        <MobileStatTile
          label="Gol"
          tone={tone(mark.goals === "equal")}
          srStatus={mark.correct ? TONE_LABELS.hit : ARROW_LABELS[mark.goals]}
          spanClass="col-span-4"
          valueClass="text-sm"
        >
          {renderNumber(String(row.goals), mark.goals)}
        </MobileStatTile>
        <MobileStatTile
          label="Maç"
          tone={tone(mark.apps === "equal")}
          srStatus={mark.correct ? TONE_LABELS.hit : ARROW_LABELS[mark.apps]}
          spanClass="col-span-4"
          valueClass="text-sm"
        >
          {renderNumber(String(row.apps), mark.apps)}
        </MobileStatTile>
        <div
          className={`col-span-12 relative flex min-h-[2.75rem] flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 rounded-xl px-3 py-2 text-center text-xs leading-tight ${CELL_TONE_CLASSES[clubsTone]}`}
        >
          <dt className={`shrink-0 font-medium ${CELL_LABEL_CLASSES[clubsTone]}`}>Ortak kulüp</dt>
          <dd className="font-bold text-white break-words">
            {mark.clubs.length > 0 ? (
              mark.clubs.map((club) => club.name).join(", ")
            ) : (
              <>
                <span aria-hidden="true">—</span>
                <span className="sr-only">Ortak kulüp yok</span>
              </>
            )}
            <StatusIndicator
              status={CELL_STATUS[clubsTone]}
              label={mark.clubs.length > 0 || mark.correct ? TONE_LABELS[clubsTone] : undefined}
              variant="corner"
              size="xxs"
            />
          </dd>
        </div>
      </dl>
    </article>
  )
}

function GuessRow({ name, row, mark }: { name: string; row: KimRow; mark: KimMarks }) {
  const tone = (ok: boolean): "hit" | "miss" => (ok || mark.correct ? "hit" : "miss")
  const numberCell = (value: string, arrow: KimArrow) => {
    const cellTone = tone(arrow === "equal")
    return (
      <TableCell className="p-0.5 text-center align-middle bg-slate-900/75 first:pl-2 last:pr-2 first:border-l last:border-r border-white/10">
        <Cell tone={cellTone} srStatus={mark.correct ? TONE_LABELS.hit : ARROW_LABELS[arrow]}>
          <span className="flex flex-col items-center">
            {value}
            {ARROWS[arrow] && (
              <span aria-hidden="true" className="text-sm leading-none">
                {ARROWS[arrow]}
              </span>
            )}
          </span>
        </Cell>
      </TableCell>
    )
  }
  const natTone = tone(mark.nat)
  const groupTone = tone(mark.group)
  const clubsTone: "hit" | "near" | "miss" = mark.correct ? "hit" : mark.clubs.length > 0 ? "near" : "miss"

  return (
    <TableBody className="before:table-row before:h-1.5 before:content-['']">
      <TableRow>
        <TableHead
          scope="rowgroup"
          colSpan={7}
          className="rounded-t-xl border-x border-t border-white/10 bg-slate-900/75 px-3 pt-2 pb-1 text-left text-sm font-bold text-white"
        >
          <span className="block truncate">{name}</span>
        </TableHead>
      </TableRow>
      <TableRow>
        <TableCell className="p-0.5 pl-2 text-center align-middle border-l border-white/10 bg-slate-900/75">
          <Cell tone={natTone} title={row.nat} srStatus={TONE_LABELS[natTone]}>
            <Flag country={row.nat} className="h-3.5 w-5" />
          </Cell>
        </TableCell>
        <TableCell className="p-0.5 text-center align-middle bg-slate-900/75">
          <Cell tone={groupTone} srStatus={TONE_LABELS[groupTone]}>
            {KIM_GROUPS[row.group]}
          </Cell>
        </TableCell>
        {numberCell(kimSeasonLabel(row.first), mark.first)}
        {numberCell(kimSeasonLabel(row.last, "last"), mark.last)}
        {numberCell(String(row.clubs.length), mark.teams)}
        {numberCell(String(row.goals), mark.goals)}
        {numberCell(String(row.apps), mark.apps)}
      </TableRow>
      <TableRow>
        <TableCell
          colSpan={7}
          className="rounded-b-xl border-x border-b border-white/10 bg-slate-900/75 px-2 pt-0.5 pb-2"
        >
          <Cell tone={clubsTone} srStatus={mark.clubs.length > 0 || mark.correct ? TONE_LABELS[clubsTone] : undefined}>
            <span className="mr-1.5 shrink-0 font-normal text-white">Ortak kulüp</span>
            {mark.clubs.length > 0 ? (
              mark.clubs.map((club) => club.name).join(", ")
            ) : (
              <>
                <span aria-hidden="true">—</span>
                <span className="sr-only">Ortak kulüp yok</span>
              </>
            )}
          </Cell>
        </TableCell>
      </TableRow>
    </TableBody>
  )
}

export function KimGame() {
  const { daily, error } = useDailyPuzzle("kim")
  const storageKey = daily ? `kim:${daily.dateKey}:${kimPuzzleId(daily.puzzle)}` : null
  const { state, setState, ready } = useStoredState<KimState>(storageKey, kimInitialState)
  const guessIds = useMemo(() => state.guesses.map((entry) => entry.player), [state.guesses])
  const { players, allGuessesLoaded, error: playersError, ensurePlayer } = useKimPlayers(guessIds, ready)
  const [message, setMessage] = useState<string | null>(null)
  const announce = useAnnounce()

  const stateRef = useRef(state)
  stateRef.current = state
  const messageRef = useRef(message)
  messageRef.current = message
  const pendingIdsRef = useRef(new Set<number>())
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const puzzle = daily?.puzzle
  const finished = Boolean(puzzle && ready && kimFinished(puzzle, state))
  const resultShareRef = useCompletionFocus(
    Boolean(puzzle && ready && (state.guesses.length === 0 || allGuessesLoaded)),
    finished
  )
  const rows =
    puzzle && players
      ? state.guesses.flatMap((guess) => {
          const row = kimRow(players, guess.player)
          return row ? [{ guess, row, mark: kimMarks(puzzle, guess.player, row) }] : []
        })
      : []

  const guess = async (player: PlayerOption) => {
    if (!puzzle) return
    const current = stateRef.current
    if (kimFinished(puzzle, current)) return
    if (current.guesses.some((entry) => entry.player === player.id)) {
      const nextMessage = "Bu oyuncuyu zaten denedin."
      if (nextMessage === messageRef.current) {
        announce(nextMessage, "assertive")
      }
      messageRef.current = nextMessage
      setMessage(nextMessage)
      return
    }
    if (pendingIdsRef.current.has(player.id)) return
    pendingIdsRef.current.add(player.id)
    try {
      const loaded = await ensurePlayer(player.id)
      if (!mountedRef.current) return
      if (!kimRow(loaded, player.id)) return
      const latest = stateRef.current
      const outcome = kimGuess(puzzle, latest, { player: player.id, name: player.name })
      if (outcome.result === "over") return
      const nextMessage = outcome.result === "duplicate" ? "Bu oyuncuyu zaten denedin." : null
      stateRef.current = outcome.state
      setState(outcome.state)
      if (nextMessage && nextMessage === messageRef.current) {
        announce(nextMessage, "assertive")
      }
      messageRef.current = nextMessage
      setMessage(nextMessage)
      if (outcome.result !== "duplicate") {
        if (kimFinished(puzzle, outcome.state)) {
          const prefix = kimSolved(puzzle, outcome.state) ? "Kazandın" : "Kaybettin"
          announce(`${prefix}. ${puzzle.name}. ${kimLine(puzzle)}`, "polite")
        } else {
          const remaining = KIM_GUESSES - outcome.state.guesses.length
          announce(`${player.name} eklendi. Kalan hak: ${remaining}.`, "polite")
        }
      }
    } catch (err) {
      if (!mountedRef.current) return
      const nextMessage = err instanceof Error ? err.message : "Oyuncu verisi yüklenemedi."
      if (nextMessage === messageRef.current) {
        announce(nextMessage, "assertive")
      }
      messageRef.current = nextMessage
      setMessage(nextMessage)
    } finally {
      pendingIdsRef.current.delete(player.id)
    }
  }

  return (
    <GameShell
      game="kim"
      wide
      number={daily?.number}
      rules={RULES}
      finished={finished}
      error={error ?? playersError}
      loading={!daily || !ready || (state.guesses.length > 0 && !allGuessesLoaded)}
    >
      {puzzle && (
        <>
          {finished ? (
            <div
              className={`rounded-xl border px-4 py-3 text-center ${
                kimSolved(puzzle, state)
                  ? "bg-emerald-700/80 border-solid border-emerald-300/80"
                  : "bg-red-700/60 border-dashed border-red-300/80"
              }`}
            >
              <div className="mb-1 flex justify-center">
                <StatusIndicator
                  status={kimSolved(puzzle, state) ? "correct" : "wrong"}
                  label={kimSolved(puzzle, state) ? "Kazandın" : "Kaybettin"}
                  variant="pill"
                />
              </div>
              <div className="text-lg font-bold">{puzzle.name}</div>
              <div className="text-xs text-white/85">{kimLine(puzzle)}</div>
            </div>
          ) : (
            <>
              <div className="text-sm text-slate-300">
                Kalan hak: <span className="font-bold text-white">{KIM_GUESSES - state.guesses.length}</span>
              </div>
              <PlayerSearch onSelect={(player) => void guess(player)} hints="years" />
            </>
          )}
          <StatusMessage as="p" variant="alert" className="text-sm text-amber-300 text-center">
            {!finished ? message : null}
          </StatusMessage>

          {rows.length > 0 && (
            <div className="sm:hidden flex flex-col gap-3">
              {[...rows].reverse().map(({ guess: entry, row, mark }) => (
                <KimGuessCard key={entry.player} name={entry.name} row={row} mark={mark} />
              ))}
            </div>
          )}

          <Table className="hidden sm:table table-fixed border-separate border-spacing-0">
            <TableCaption className="sr-only">Kim tahmin tablosu</TableCaption>
            {/* Uyruk, Mevki, İlk sezon, Son sezon, takım sayısı, Gol, Maç — 3/5/6.5/6.5/3.6(sm:6.5)/3.4/3.4 ratios */}
            <colgroup>
              <col className="w-[9.6%] sm:w-[8.9%]" />
              <col className="w-[15.9%] sm:w-[14.6%]" />
              <col className="w-[20.7%] sm:w-[18.9%]" />
              <col className="w-[20.7%] sm:w-[18.9%]" />
              <col className="w-[11.5%] sm:w-[18.9%]" />
              <col className="w-[10.8%] sm:w-[9.9%]" />
              <col className="w-[10.8%] sm:w-[9.9%]" />
            </colgroup>
            <TableHeader>
              <TableRow className="text-center text-[11px] leading-tight text-slate-400">
                <TableHead scope="col" className="rounded-l-lg bg-white/5 px-1 py-1.5 text-center font-normal">
                  Uyruk
                </TableHead>
                <TableHead scope="col" className="bg-white/5 px-1 py-1.5 text-center font-normal">
                  Mevki
                </TableHead>
                <TableHead scope="col" className="bg-white/5 px-1 py-1.5 text-center font-normal">
                  İlk sezon
                </TableHead>
                <TableHead scope="col" className="bg-white/5 px-1 py-1.5 text-center font-normal">
                  Son sezon
                </TableHead>
                <TableHead scope="col" className="bg-white/5 px-1 py-1.5 text-center font-normal">
                  <span className="sm:hidden">Takım sayısı</span>
                  <span className="hidden sm:inline">Süper Lig&apos;de oynadığı takım sayısı</span>
                </TableHead>
                <TableHead scope="col" className="bg-white/5 px-1 py-1.5 text-center font-normal">
                  Gol
                </TableHead>
                <TableHead scope="col" className="rounded-r-lg bg-white/5 px-1 py-1.5 text-center font-normal">
                  Maç
                </TableHead>
              </TableRow>
            </TableHeader>
            {[...rows].reverse().map(({ guess: entry, row, mark }) => (
              <GuessRow key={entry.player} name={entry.name} row={row} mark={mark} />
            ))}
          </Table>

          {!finished && state.guesses.length > 0 && (
            <Button
              onClick={() => {
                setState(kimGiveUp(state))
                setMessage(null)
                announce(`Kaybettin. ${puzzle.name}. ${kimLine(puzzle)}`, "polite")
              }}
              className="bg-slate-700 hover:bg-slate-600 text-white rounded-xl"
            >
              Pes et
            </Button>
          )}

          {finished && daily && (
            <ResultPanel
              game="kim"
              dateKey={daily.dateKey}
              score={kimScore(puzzle, state)}
              shareText={kimShareText(
                rows.map(({ mark }) => mark),
                daily.number,
                `${SHARE_ORIGIN}${NEW_GAMES.kim.path}`
              )}
              shareButtonRef={resultShareRef}
            />
          )}
        </>
      )}
    </GameShell>
  )
}
