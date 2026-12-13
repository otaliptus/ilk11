"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { GameFooter } from "@/components/ui/game-footer"
import { PageShell } from "@/components/ui/page-shell"
import { GameScore } from "@/components/ui/game-score"
import { StatusGlyph } from "@/components/ui/status-indicator"
import { LivesIndicator } from "@/components/ui/lives-indicator"
import { Combobox } from "@/components/ui/combobox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { StatusMessage } from "@/components/ui/status-message"
import { useAnnounce } from "@/components/live-announcer"
import { FormField } from "@/components/ui/form-field"
import {
  ILK10_MAX_LIVES,
  applyIlk10Guess,
  buildIlk10ShareText,
  createInitialIlk10State,
  getIlk10Board,
  getIlk10Candidates,
  getIlk10MissDetails,
  getIlk10QuestionCacheToken,
  getIlk10StatusMessage,
  getIlk10StorageKey,
  getRemainingLives,
  isIlk10Finished,
  isIlk10Solved,
  matchIlk10Candidate,
  normalizeIlk10Answer,
  rehydrateIlk10State,
} from "@/lib/ilk10"
import {
  type Ilk10DailyPayload,
  type Ilk10EntityTypeSchedule,
  type IndexedAutocompleteSuggestion,
  type TrimmedAutocompleteEntry,
  type PlayerEntry,
  PLAYER_PARTS,
  expandPlayer,
  buildEntityAutocompletePool,
  buildExactTermSuggestionMap,
  decodeTrimmedAutocomplete,
  getExactMatchingSuggestionsFromMap,
  getExactUniqueSuggestionEntityIdFromMap,
  getScheduledEntityType,
  resolveIlk10Suggestion,
  searchIlk10Suggestions,
} from "@/lib/ilk10-autocomplete"
import { getTurkeyDateKey } from "@/lib/date"
import type { Ilk10EntityType, Ilk10Question, Ilk10StoredState } from "@/types/ilk10"
import { LeaderboardModal } from "@/components/leaderboard-modal"
import { LeaderboardSubmit } from "@/components/leaderboard-submit"
import { Copy, Share2, Trophy } from "lucide-react"

const AUTOCOMPLETE_LIMIT = 8
const ADMIN_STORAGE_PREFIX = "staging-admin:"
const BUILD_ID = process.env.NEXT_PUBLIC_BUILD_ID ?? "dev"

const autocompletePromises = new Map<Ilk10EntityType, Promise<IndexedAutocompleteSuggestion[]>>()
let entityTypesCache: Ilk10EntityTypeSchedule | null = null
let entityTypesPromise: Promise<Ilk10EntityTypeSchedule | null> | null = null

async function fetchAutocompleteRows<T>(file: string): Promise<T[]> {
  const response = await fetch(`/data/ilk10/autocomplete/${file}.json?v=${encodeURIComponent(BUILD_ID)}`)
  if (!response.ok) throw new Error(`Liste yüklenemedi (${response.status})`)
  const entries = await response.json()
  if (!Array.isArray(entries) || !entries.length) throw new Error("Liste yüklenemedi")
  return entries
}

async function loadPlayerPool(): Promise<IndexedAutocompleteSuggestion[]> {
  // Preserve build order even when the requests finish out of order. Publish
  // only the complete pool so the suggestions never depend on network timing.
  const parts = await Promise.all(Array.from({ length: PLAYER_PARTS }, (_, i) =>
    fetchAutocompleteRows<PlayerEntry>(`player-${i}`)
  ))
  const pool: IndexedAutocompleteSuggestion[] = []
  let start = performance.now()
  for (const rows of parts) {
    for (let i = 0; i < rows.length; i += 256) {
      pool.push(...decodeTrimmedAutocomplete(rows.slice(i, i + 256).map(expandPlayer), "player"))
      if (performance.now() - start >= 6) {
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
        start = performance.now()
      }
    }
  }
  return pool
}

function loadIlk10Autocomplete(entityType: Ilk10EntityType): Promise<IndexedAutocompleteSuggestion[]> {
  let promise = autocompletePromises.get(entityType)
  if (!promise) {
    const request = entityType === "player"
      ? loadPlayerPool()
      : fetchAutocompleteRows<TrimmedAutocompleteEntry>(entityType)
          .then((entries) => decodeTrimmedAutocomplete(entries, entityType))
    promise = request
      .catch((err) => {
        autocompletePromises.delete(entityType)
        throw err
      })
    autocompletePromises.set(entityType, promise)
  }
  return promise
}

function preloadIlk10Autocomplete(entityType: Ilk10EntityType): void {
  void loadIlk10Autocomplete(entityType).catch(() => {})
}

function loadIlk10EntityTypes(): Promise<Ilk10EntityTypeSchedule | null> {
  if (entityTypesCache) {
    return Promise.resolve(entityTypesCache)
  }

  if (!entityTypesPromise) {
    entityTypesPromise = fetch(`/data/ilk10/entity-types.json?v=${encodeURIComponent(BUILD_ID)}`)
      .then((res) => {
        if (!res.ok) return null
        return res.json() as Promise<Ilk10EntityTypeSchedule>
      })
      .then((schedule) => {
        if (
          !schedule ||
          typeof schedule.defaultEntityType !== "string" ||
          typeof schedule.firstDateKey !== "string" ||
          typeof schedule.lastDateKey !== "string" ||
          !schedule.byDate ||
          typeof schedule.byDate !== "object"
        ) {
          entityTypesPromise = null
          return null
        }
        entityTypesCache = schedule
        return schedule
      })
      .catch(() => {
        entityTypesPromise = null
        return null
      })
  }

  return entityTypesPromise
}

async function fetchIlk10Daily(dateKey: string): Promise<Ilk10DailyPayload> {
  const res = await fetch(`/data/ilk10/daily/${dateKey}.json?v=${encodeURIComponent(BUILD_ID)}`)
  if (!res.ok) {
    throw new Error(`Oyun yüklenemedi (${res.status})`)
  }

  const payload = (await res.json()) as Ilk10DailyPayload
  if (
    !payload ||
    payload.dateKey !== dateKey ||
    !payload.question ||
    !Array.isArray(payload.question.answers)
  ) {
    throw new Error("Oyun yüklenemedi")
  }

  return payload
}

type Ilk10GamePageProps = {
  adminMode?: boolean
  forcedDateKey?: string | null
  onForcedDateChange?: (dateKey: string) => void
}

function highlightMatch(text: string, query: string): React.ReactNode {
  if (!query) return text
  const normalizedQuery = normalizeIlk10Answer(query)
  if (!normalizedQuery) return text

  // Build a mapping from normalized positions back to original positions.
  // Each original char either maps to a normalized char or is skipped (spaces, hyphens, etc.)
  const normToOrig: number[] = []
  for (let i = 0; i < text.length; i++) {
    const charNorm = normalizeIlk10Answer(text[i])
    for (let j = 0; j < charNorm.length; j++) {
      normToOrig.push(i)
    }
  }

  const normalizedText = normalizeIlk10Answer(text)
  const matchStart = normalizedText.indexOf(normalizedQuery)
  if (matchStart === -1) return text

  const matchEnd = matchStart + normalizedQuery.length - 1
  const origStart = normToOrig[matchStart]
  const origEnd = normToOrig[matchEnd]
  if (origStart === undefined || origEnd === undefined) return text

  const before = text.slice(0, origStart)
  const match = text.slice(origStart, origEnd + 1)
  const after = text.slice(origEnd + 1)
  return (
    <>
      {before}
      <span className="font-bold text-white">{match}</span>
      {after}
    </>
  )
}

function getEntityTypeLabel(entityType: Ilk10EntityType): string {
  switch (entityType) {
    case "player":
      return "oyuncu"
    case "coach":
      return "teknik direktör"
    case "referee":
      return "hakem"
    case "team":
      return "takım"
    default:
      return "isim"
  }
}

function parseStoredState(rawValue: string | null): Ilk10StoredState | null {
  try {
    if (!rawValue) return null

    const parsed = JSON.parse(rawValue) as Partial<Ilk10StoredState>
    return {
      foundIndexes: Array.isArray(parsed.foundIndexes) ? parsed.foundIndexes : [],
      missCount: typeof parsed.missCount === "number" ? parsed.missCount : 0,
      guessEvents: Array.isArray(parsed.guessEvents) ? parsed.guessEvents : [],
      completedAt: typeof parsed.completedAt === "string" ? parsed.completedAt : undefined,
    }
  } catch {
    return null
  }
}

function compareStoredStates(
  question: Ilk10Question,
  left: Ilk10StoredState,
  right: Ilk10StoredState
): number {
  const leftFinished = Number(isIlk10Finished(question, left))
  const rightFinished = Number(isIlk10Finished(question, right))
  if (leftFinished !== rightFinished) return leftFinished - rightFinished

  if (left.foundIndexes.length !== right.foundIndexes.length) {
    return left.foundIndexes.length - right.foundIndexes.length
  }

  if (left.guessEvents.length !== right.guessEvents.length) {
    return left.guessEvents.length - right.guessEvents.length
  }

  if (left.missCount !== right.missCount) {
    return right.missCount - left.missCount
  }

  return (Date.parse(left.completedAt ?? "") || 0) - (Date.parse(right.completedAt ?? "") || 0)
}

function loadStoredState(
  question: Ilk10Question,
  questionId: string,
  dateKey: string,
  storageKey: string,
  storagePrefix = ""
): Ilk10StoredState {
  if (typeof window === "undefined") {
    return createInitialIlk10State()
  }

  const legacyStorageKey = `${storagePrefix}${getIlk10StorageKey(questionId, dateKey)}`
  const versionedPrefix = `${storagePrefix}ilk10:${questionId}:${dateKey}:`
  const active = parseStoredState(localStorage.getItem(storageKey))
  if (active?.guessEvents.length) return rehydrateIlk10State(question, active)

  let bestState: Ilk10StoredState | null = null
  const considerCandidate = (candidateKey: string) => {
    const parsed = parseStoredState(localStorage.getItem(candidateKey))
    if (!parsed) return

    const rehydrated = rehydrateIlk10State(question, parsed)
    if (!bestState || compareStoredStates(question, rehydrated, bestState) > 0) {
      bestState = rehydrated
    }
  }

  // A legacy save can be empty or older than a previous version of this board.
  considerCandidate(legacyStorageKey)
  for (let index = 0; index < localStorage.length; index += 1) {
    const key = localStorage.key(index)
    if (!key) continue
    if (key.startsWith(versionedPrefix)) {
      considerCandidate(key)
    }
  }

  return bestState ?? createInitialIlk10State()
}

function parseDateKeyInput(dateKey: string | null | undefined): Date | null {
  if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    return null
  }

  const [year, month, day] = dateKey.split("-").map(Number)
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return null
  }

  return new Date(Date.UTC(year, month - 1, day, 12, 0, 0))
}

function shiftDateKey(dateKey: string, dayDelta: number): string {
  const baseDate = parseDateKeyInput(dateKey)
  if (!baseDate) {
    return dateKey
  }

  const shifted = new Date(baseDate.getTime())
  shifted.setUTCDate(shifted.getUTCDate() + dayDelta)
  return getTurkeyDateKey(shifted)
}

function Ilk10ShareCopyButton({
  shareCopied,
  onCopy,
}: {
  shareCopied: boolean
  onCopy: () => Promise<boolean>
}) {
  const announce = useAnnounce()

  const handleClick = async () => {
    if (await onCopy()) {
      announce("Kopyalandı", "polite")
    }
  }

  return (
    <Button
      onClick={handleClick}
      className="rounded-xl font-bold h-11 border border-emerald-400/30"
    >
      <Copy aria-hidden="true" className="h-4 w-4 mr-2" />
      {shareCopied ? "Kopyalandı" : "Paylaş"}
    </Button>
  )
}

export function Ilk10GamePage({
  adminMode = false,
  forcedDateKey = null,
  onForcedDateChange,
}: Ilk10GamePageProps) {
  const [currentDate, setCurrentDate] = useState(() => new Date())
  const selectedDate = useMemo(
    () => (adminMode ? parseDateKeyInput(forcedDateKey) ?? currentDate : currentDate),
    [adminMode, currentDate, forcedDateKey]
  )
  const targetDateKey = useMemo(() => getTurkeyDateKey(selectedDate), [selectedDate])
  const [dailyPick, setDailyPick] = useState<Ilk10DailyPayload | null>(null)
  const [dailyError, setDailyError] = useState<string | null>(null)
  const [dailyRetryCount, setDailyRetryCount] = useState(0)
  const [autocompleteRetryCount, setAutocompleteRetryCount] = useState(0)
  const [autocompleteState, setAutocompleteState] = useState<{
    entityType: Ilk10EntityType
    pool: IndexedAutocompleteSuggestion[] | null
  } | null>(null)
  const dailyQuestion = dailyPick?.question ?? null
  const candidates = useMemo(() => getIlk10Candidates(dailyQuestion?.answers ?? []), [dailyQuestion])
  const dailyCacheToken = useMemo(
    () => (dailyQuestion ? getIlk10QuestionCacheToken(dailyQuestion) : null),
    [dailyQuestion]
  )
  const storagePrefix = adminMode ? ADMIN_STORAGE_PREFIX : ""
  const dailyStorageKey = useMemo(
    () =>
      dailyPick && dailyQuestion && dailyCacheToken
        ? `${storagePrefix}${getIlk10StorageKey(dailyQuestion.id, dailyPick.dateKey, dailyCacheToken)}`
        : null,
    [dailyCacheToken, dailyPick, dailyQuestion, storagePrefix]
  )
  const dailyGameNumber = dailyPick?.dayIndex ?? 0
  const [gameState, setGameState] = useState<Ilk10StoredState>(createInitialIlk10State)
  const [loadedStorageKey, setLoadedStorageKey] = useState<string | null>(null)
  const [isHydratingState, setIsHydratingState] = useState(true)
  const [guess, setGuess] = useState("")
  const [feedback, setFeedback] = useState("")
  const [showLeaderboard, setShowLeaderboard] = useState(false)
  const [showSummary, setShowSummary] = useState(false)
  const [shareCopied, setShareCopied] = useState(false)
  const [boardFx, setBoardFx] = useState<{ kind: "success" | "error"; key: number; answerIndex?: number } | null>(
    null
  )
  const inputRef = useRef<HTMLInputElement | null>(null)
  const summaryRef = useRef<HTMLButtonElement | null>(null)
  const returnToGuess = useRef(false)
  const boardFxTimeoutRef = useRef<number | null>(null)
  const feedbackRafRef = useRef<number | null>(null)

  const showFeedback = (nextMessage: string) => {
    if (feedbackRafRef.current !== null && typeof window !== "undefined") {
      window.cancelAnimationFrame(feedbackRafRef.current)
      feedbackRafRef.current = null
    }

    if (nextMessage && nextMessage === feedback && typeof window !== "undefined") {
      setFeedback("")
      feedbackRafRef.current = window.requestAnimationFrame(() => {
        feedbackRafRef.current = null
        setFeedback(nextMessage)
      })
      return
    }

    setFeedback(nextMessage)
  }

  // Scan animation: sweeps rows 9→0 (bottom to top) with yellow highlight
  const SCAN_STEP_MS = 250
  const [scanRow, setScanRow] = useState(-1) // -1 = inactive, 0-9 = current highlighted row
  const scanDataRef = useRef<{
    matchRow: number // answer index on hit, -1 on miss
    outcome: ReturnType<typeof applyIlk10Guess>
    message: string
  } | null>(null)
  const scanTimerRef = useRef<number | null>(null)

  useEffect(() => {
    if (scanRow < 0 || !scanDataRef.current) return

    const { matchRow, outcome, message } = scanDataRef.current

    // Hit: hold green on the matched row, then resolve
    if (scanRow === matchRow) {
      scanTimerRef.current = window.setTimeout(() => {
        setScanRow(-1)
        setGameState(outcome.nextState)
        setFeedback(message)
        scanDataRef.current = null
        setBoardFx({ kind: "success", key: Date.now(), answerIndex: matchRow })
        boardFxTimeoutRef.current = window.setTimeout(() => {
          setBoardFx(null)
        }, 600)
      }, 400)
      return () => { if (scanTimerRef.current) window.clearTimeout(scanTimerRef.current) }
    }

    // Advance to next row, or resolve miss if past row 0
    scanTimerRef.current = window.setTimeout(() => {
      const nextRow = scanRow - 1
      if (nextRow < 0 && matchRow === -1) {
        setScanRow(-1)
        setGameState(outcome.nextState)
        setFeedback(message)
        scanDataRef.current = null
        setBoardFx({ kind: "error", key: Date.now() })
        boardFxTimeoutRef.current = window.setTimeout(() => {
          setBoardFx(null)
        }, 450)
      } else {
        setScanRow(nextRow)
      }
    }, SCAN_STEP_MS)

    return () => { if (scanTimerRef.current) window.clearTimeout(scanTimerRef.current) }
  }, [scanRow])

  useEffect(() => {
    let cancelled = false
    setDailyError(null)
    setDailyPick((prev) => (prev?.dateKey === targetDateKey ? prev : null))
    setScanRow(-1)
    scanDataRef.current = null
    setBoardFx(null)

    const knownEntityType = entityTypesCache
      ? getScheduledEntityType(entityTypesCache, targetDateKey)
      : null
    if (knownEntityType && knownEntityType !== "player") {
      preloadIlk10Autocomplete(knownEntityType)
    } else if (!knownEntityType) {
      void loadIlk10EntityTypes().then((schedule) => {
        if (cancelled || !schedule) return
        const scheduledEntityType = getScheduledEntityType(schedule, targetDateKey)
        if (scheduledEntityType && scheduledEntityType !== "player") {
          preloadIlk10Autocomplete(scheduledEntityType)
        }
      })
    }

    fetchIlk10Daily(targetDateKey)
      .then((payload) => {
        if (cancelled) return
        preloadIlk10Autocomplete(payload.question.entityType)
        setDailyPick(payload)
        setDailyError(null)
      })
      .catch((err) => {
        if (cancelled) return
        setDailyPick(null)
        setDailyError(err instanceof Error ? err.message : "Oyun yüklenemedi")
      })

    return () => {
      cancelled = true
    }
  }, [targetDateKey, dailyRetryCount])

  const activeEntityType = dailyQuestion?.entityType ?? null
  const activePool = autocompleteState?.entityType === activeEntityType ? autocompleteState.pool : undefined

  useEffect(() => {
    if (!activeEntityType) return
    let cancelled = false
    setAutocompleteState(null)

    loadIlk10Autocomplete(activeEntityType)
      .then((pool) => {
        if (!cancelled) {
          setAutocompleteState({ entityType: activeEntityType, pool })
        }
      })
      .catch(() => {
        if (!cancelled) setAutocompleteState({ entityType: activeEntityType, pool: null })
      })

    return () => {
      cancelled = true
    }
  }, [activeEntityType, autocompleteRetryCount])

  useEffect(() => {
    if (!dailyPick || !dailyQuestion || !dailyStorageKey) {
      setIsHydratingState(true)
      setLoadedStorageKey(null)
      return
    }

    setIsHydratingState(true)
    const storedState = loadStoredState(
      dailyQuestion,
      dailyQuestion.id,
      dailyPick.dateKey,
      dailyStorageKey,
      storagePrefix
    )
    setGameState(storedState)
    setLoadedStorageKey(dailyStorageKey)
    setShowSummary(isIlk10Finished(dailyQuestion, storedState))
    setGuess("")
    setFeedback("")
    setShareCopied(false)
    setIsHydratingState(false)
  }, [dailyPick, dailyQuestion, dailyStorageKey, storagePrefix])

  useEffect(() => {
    if (activePool && !isHydratingState && document.activeElement === document.body) inputRef.current?.focus()
  }, [activePool, isHydratingState])

  useEffect(() => {
    return () => {
      if (boardFxTimeoutRef.current) window.clearTimeout(boardFxTimeoutRef.current)
      if (scanTimerRef.current) window.clearTimeout(scanTimerRef.current)
      if (feedbackRafRef.current !== null) window.cancelAnimationFrame(feedbackRafRef.current)
    }
  }, [])

  useEffect(() => {
    if (adminMode) return
    if (typeof window === "undefined") return

    const refreshCurrentDate = () => setCurrentDate(new Date())

    const intervalId = window.setInterval(refreshCurrentDate, 60_000)
    const handleVisibilityChange = () => {
      if (!document.hidden) {
        refreshCurrentDate()
      }
    }

    document.addEventListener("visibilitychange", handleVisibilityChange)
    window.addEventListener("focus", refreshCurrentDate)

    return () => {
      window.clearInterval(intervalId)
      document.removeEventListener("visibilitychange", handleVisibilityChange)
      window.removeEventListener("focus", refreshCurrentDate)
    }
  }, [adminMode])

  useEffect(() => {
    if (!dailyStorageKey || loadedStorageKey !== dailyStorageKey) return

    try {
      localStorage.setItem(dailyStorageKey, JSON.stringify(gameState))
    } catch {
      // ignore storage errors
    }
  }, [dailyStorageKey, gameState, loadedStorageKey])

  const remainingLives = getRemainingLives(gameState)
  const solved = dailyQuestion ? isIlk10Solved(dailyQuestion, gameState) : false
  const finished = dailyQuestion ? isIlk10Finished(dailyQuestion, gameState) : false
  const interactionLocked = !activePool || isHydratingState || finished || Boolean(boardFx) || scanRow >= 0

  useEffect(() => {
    if (finished) {
      returnToGuess.current = false
      setShowSummary(true)
    }
  }, [finished])

  useEffect(() => {
    if (interactionLocked || !returnToGuess.current) return
    returnToGuess.current = false
    if (document.activeElement === document.body) inputRef.current?.focus()
  }, [interactionLocked])

  const foundSet = useMemo(() => new Set(gameState.foundIndexes), [gameState.foundIndexes])
  const wrongGuesses = useMemo(
    () => gameState.guessEvents.filter((event) => !event.correct).map((event) => ({
      event,
      details: dailyQuestion && getIlk10MissDetails(dailyQuestion, event),
    })),
    [dailyQuestion, gameState.guessEvents]
  )
  const lastMiss = wrongGuesses.at(-1)?.details
  const board = useMemo(() => getIlk10Board(dailyQuestion?.answers ?? [], gameState), [dailyQuestion, gameState])
  const entityAutocompletePool = useMemo(() => {
    if (!dailyQuestion || !activePool) return []
    return buildEntityAutocompletePool(dailyQuestion, activePool)
  }, [activePool, dailyQuestion])
  const exactTermSuggestionMap = useMemo(
    () => buildExactTermSuggestionMap(entityAutocompletePool),
    [entityAutocompletePool]
  )
  const autocompleteSuggestions = useMemo(() => {
    if (finished) {
      return []
    }

    return searchIlk10Suggestions(entityAutocompletePool, guess, AUTOCOMPLETE_LIMIT)
  }, [entityAutocompletePool, finished, guess])
  const shareText = useMemo(
    () => (dailyQuestion ? buildIlk10ShareText(dailyQuestion, gameState, dailyGameNumber) : ""),
    [dailyGameNumber, dailyQuestion, gameState]
  )
  const feedbackText = isHydratingState ? "Kayitli ilerleme yukleniyor..." : feedback
  const adminDateValue = forcedDateKey ?? targetDateKey

  const submitGuess = (rawGuess = guess, guessedEntityId?: string) => {
    if (interactionLocked || !dailyQuestion) return

    const normalizedRaw = normalizeIlk10Answer(rawGuess)
    // Free-text submissions can use the same short names as the picker.
    // Only the ten scoring slots and their ties are eligible in applyIlk10Guess.
    const names = dailyQuestion.belowCutoff ? [...candidates, ...dailyQuestion.belowCutoff.entries] : candidates
    const match = matchIlk10Candidate(names, normalizedRaw, guessedEntityId)
    const resolvedEntityId = guessedEntityId ?? names[match]?.entityId ??
      getExactUniqueSuggestionEntityIdFromMap(exactTermSuggestionMap, normalizedRaw)
    const isInPool = getExactMatchingSuggestionsFromMap(exactTermSuggestionMap, normalizedRaw).length > 0
    if (!isInPool && match < 0) {
      showFeedback("Listeden bir isim seç")
      return
    }

    const outcome = applyIlk10Guess(dailyQuestion, gameState, rawGuess, new Date(), resolvedEntityId)

    // For correct/incorrect guesses, start scan animation (delays state update)
    if (outcome.guessEvent) {
      setGuess("")
      setFeedback("")
      if (boardFxTimeoutRef.current) window.clearTimeout(boardFxTimeoutRef.current)

      const matchRow = outcome.guessEvent.answerIndex ?? -1
      const answer = candidates[outcome.guessEvent.candidateIndex ?? matchRow]
      const miss = getIlk10MissDetails(dailyQuestion, outcome.guessEvent)
      const message = answer
        ? `${answer.displayValue ?? answer.value} · ${answer.scoreLabel || "+1 puan"} · ${outcome.nextState.foundIndexes.length}/${dailyQuestion.answers.length}`
        : `${miss?.message ?? "Listede yok."} ${getRemainingLives(outcome.nextState)}/${ILK10_MAX_LIVES} can kaldı.`
      scanDataRef.current = { matchRow, outcome, message }
      returnToGuess.current = true
      setScanRow(9) // start from bottom
      return
    }

    // Empty, repeated and excess tied answers do not spend a life.
    setGameState(outcome.nextState)
    setGuess("")
    showFeedback(getIlk10StatusMessage(outcome.status))
    inputRef.current?.focus()
  }

  const chooseSuggestion = (suggestion: IndexedAutocompleteSuggestion) => {
    if (!dailyQuestion) return
    const { guess, entityId } = resolveIlk10Suggestion(candidates, suggestion)
    submitGuess(guess, entityId)
  }

  const copyShareText = async (): Promise<boolean> => {
    try {
      await navigator.clipboard.writeText(shareText)
      setShareCopied(true)
      window.setTimeout(() => setShareCopied(false), 1800)
      return true
    } catch {
      setShareCopied(false)
      return false
    }
  }

  const clearAdminProgress = () => {
    if (!adminMode || typeof window === "undefined" || !dailyPick || !dailyQuestion || !dailyStorageKey) return

    const storageKeysToRemove = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))
      .filter((key): key is string => Boolean(key))
      .filter((key) => key.startsWith(`${ADMIN_STORAGE_PREFIX}ilk10:${dailyQuestion.id}:${dailyPick.dateKey}`))

    for (const key of storageKeysToRemove) {
      localStorage.removeItem(key)
    }

    const resetState = createInitialIlk10State()
    setGameState(resetState)
    setLoadedStorageKey(dailyStorageKey)
    setShowSummary(false)
    setGuess("")
    setFeedback("")
    setShareCopied(false)
    setScanRow(-1)
    scanDataRef.current = null
    setBoardFx(null)
    inputRef.current?.focus()
  }

  return (
    <PageShell
      className="relative p-3 sm:p-6 overflow-y-auto"
      mainClassName="flex-none w-full max-w-md sm:max-w-lg mx-auto"
      overlay={
        boardFx ? (
          <div
            key={boardFx.key}
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 z-10 ${
              boardFx.kind === "success" ? "ilk10-board-flash-success" : "ilk10-board-flash-error"
            }`}
          />
        ) : null
      }
      header={
        <header className="w-full max-w-md sm:max-w-lg mx-auto flex flex-col items-center gap-2 pt-2 pb-4">
          {adminMode && (
            <div className="w-full mb-2 rounded-2xl border border-amber-400/20 bg-black/30 p-3 text-sm text-slate-200">
              <div className="mb-2 flex items-center justify-between gap-3">
                <span className="font-mono text-xs uppercase tracking-[0.2em] text-amber-300">Staging Admin</span>
                <span className="text-xs text-slate-400">{dailyPick?.dateKey ?? targetDateKey}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  className="bg-slate-800/70 hover:bg-slate-700 border border-white/10 text-white"
                  onClick={() => onForcedDateChange?.(shiftDateKey(adminDateValue, -1))}
                >
                  Onceki Gun
                </Button>
                <FormField label="Tarih" className="w-auto" labelClassName="mb-1 text-[11px] text-slate-400">
                  {(fieldProps) => (
                    <input
                      {...fieldProps}
                      type="date"
                      value={adminDateValue}
                      onChange={(event) => onForcedDateChange?.(event.target.value)}
                      className="h-9 rounded-lg border border-white/10 bg-slate-900/70 px-3 text-base text-white outline-none focus:border-amber-400/50 focus:ring-2 focus:ring-amber-400/40"
                    />
                  )}
                </FormField>
                <Button
                  type="button"
                  size="sm"
                  className="bg-slate-800/70 hover:bg-slate-700 border border-white/10 text-white"
                  onClick={() => onForcedDateChange?.(shiftDateKey(adminDateValue, 1))}
                >
                  Sonraki Gun
                </Button>
                <Button
                  type="button"
                  size="sm"
                  className="bg-red-900/40 hover:bg-red-800/50 border border-red-400/20 text-red-100"
                  onClick={clearAdminProgress}
                >
                  Testi Sifirla
                </Button>
              </div>
              <div className="mt-2 text-xs text-slate-400">
                {dailyQuestion ? (
                  <>
                    <span className="font-mono text-slate-300">{dailyQuestion.id}</span>
                    {" · "}
                    <span>{dailyQuestion.shortLabel}</span>
                  </>
                ) : (
                  <span>{dailyError ?? "Yükleniyor..."}</span>
                )}
              </div>
            </div>
          )}
          {/* Hearts + title at top */}
          <div className="flex w-full flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
              <LivesIndicator remaining={remainingLives} max={ILK10_MAX_LIVES} />
              {dailyQuestion && !isHydratingState && (
                <GameScore score={foundSet.size} max={dailyQuestion.answers.length} />
              )}
            </div>
            {!adminMode && (
              <div className="flex w-full flex-wrap items-center justify-center gap-2 sm:w-auto sm:justify-end">
                <Button
                  onClick={() => setShowLeaderboard(true)}
                  className="flex-1 bg-slate-800/70 hover:bg-slate-700 border border-white/10 text-white rounded-xl text-sm sm:flex-none"
                  size="sm"
                >
                  <Trophy aria-hidden="true" className="h-4 w-4 mr-2 text-emerald-400" />
                  Skor Tablosu
                </Button>
                {finished && (
                  <Button
                    ref={summaryRef}
                    onClick={() => setShowSummary(true)}
                    className="flex-1 bg-emerald-700 hover:bg-emerald-800 border border-emerald-400/20 text-white rounded-xl text-sm sm:flex-none"
                    size="sm"
                  >
                    <Share2 aria-hidden="true" className="h-4 w-4 mr-2" />
                    Paylaş
                  </Button>
                )}
              </div>
            )}
          </div>
          <h1 className="text-3xl font-extrabold text-white tracking-tight font-mono uppercase">
            ilk10!
          </h1>
        </header>
      }
      footer={<GameFooter currentGame="ilk10" />}
      dialogs={
        <>
          {/* Summary dialog */}
          {dailyPick && dailyQuestion && (
            <Dialog open={showSummary} onOpenChange={setShowSummary}>
              <DialogContent fallbackFocusRef={summaryRef} className="glass grid-cols-1 border-white/10 p-4 text-white sm:max-w-sm sm:p-6">
                <DialogHeader>
                  <DialogTitle className="text-2xl font-extrabold font-mono text-center">
                    {solved ? "Çözüldü!" : "Oyun bitti"}
                  </DialogTitle>
                  <DialogDescription className="text-balance text-sm text-slate-400 text-center">
                    {dailyQuestion.prompt}
                  </DialogDescription>
                </DialogHeader>

                <div className="flex min-w-0 flex-col gap-3 sm:mt-2">
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="glass-light rounded-lg p-2">
                      <p className="text-[10px] uppercase tracking-wider text-slate-400">Skor</p>
                      <p className="text-xl font-bold font-mono text-emerald-400">
                        {foundSet.size}/{dailyQuestion.answers.length}
                      </p>
                    </div>
                    <div className="glass-light rounded-lg p-2">
                      <p className="text-[10px] uppercase tracking-wider text-slate-400">Can</p>
                      <p className="text-xl font-bold font-mono text-red-400">{remainingLives}</p>
                    </div>
                    <div className="glass-light rounded-lg p-2">
                      <p className="text-[10px] uppercase tracking-wider text-slate-400">Tahmin</p>
                      <p className="text-xl font-bold font-mono text-slate-200">
                        {gameState.guessEvents.length}
                      </p>
                    </div>
                  </div>

                  {!solved && lastMiss && (
                    <p className="text-balance text-center text-sm text-slate-200">{lastMiss.message}</p>
                  )}
                  <pre className="rounded-lg glass-light p-3 text-xs text-slate-200 font-mono whitespace-pre-wrap [overflow-wrap:anywhere]">
                    {shareText}
                  </pre>

                  <Ilk10ShareCopyButton shareCopied={shareCopied} onCopy={copyShareText} />
                  {!adminMode && (
                    <LeaderboardSubmit
                      game="ilk10"
                      submissionKey={`${dailyQuestion.id}_${dailyPick.dateKey}`}
                      gameDate={dailyPick.dateKey}
                      payload={{
                        question_id: dailyQuestion.id,
                        question_label: dailyQuestion.shortLabel,
                        found: gameState.foundIndexes.length,
                        lives_used: gameState.missCount,
                        is_complete: isIlk10Solved(dailyQuestion, gameState),
                      }}
                    />
                  )}
                </div>
              </DialogContent>
            </Dialog>
          )}
          {!adminMode && (
            <LeaderboardModal
              open={showLeaderboard}
              onOpenChange={setShowLeaderboard}
              activeGame="ilk10"
              isGameComplete={finished}
            />
          )}
        </>
      }
    >

        {wrongGuesses.length > 0 && (
          <div className="mb-2 space-y-1.5">
            <ul aria-label="Yanlış tahminler" className="flex flex-wrap gap-1.5 justify-center">
              {wrongGuesses.map(({ event, details }) => (
                <li
                  key={event.entityId ?? event.normalizedGuess}
                  className="rounded-lg bg-red-900/30 border border-red-500/30 px-3 py-1 text-sm text-red-300"
                >
                  <span className="line-through">{details?.name ?? event.guess}</span>
                  {details && <span className="font-semibold tabular-nums text-red-100"> · {details.scoreLabel}</span>}
                </li>
              ))}
            </ul>
            {lastMiss && (
              <p className="text-center text-sm text-slate-300">
                İlk 10 için en az <strong className="text-white">{lastMiss.cutoffLabel}</strong> gerekiyor.
              </p>
            )}
          </div>
        )}

        <StatusMessage className="sr-only">
          {!dailyError && !dailyQuestion ? "Günün sorusu yükleniyor..." : dailyQuestion?.prompt}
        </StatusMessage>
        {/* Answer slots */}
        {dailyError ? (
          <div className="glass rounded-2xl p-6 text-center flex flex-col items-center gap-3">
            <p role="alert" className="text-sm text-red-300">{dailyError}</p>
            <Button
              type="button"
              onClick={() => setDailyRetryCount((count) => count + 1)}
              className="rounded-xl font-bold border border-emerald-400/30"
            >
              Tekrar Dene
            </Button>
          </div>
        ) : !dailyQuestion ? (
          <div aria-hidden="true" className="glass rounded-2xl p-6 text-center text-sm text-slate-300">
            Günün sorusu yükleniyor...
          </div>
        ) : (
          <>
        <div className="glass rounded-2xl p-2 sm:p-3">
          <ul className="flex flex-col gap-2">
            {board.slots.map((answer, index) => {
              const found = foundSet.has(index)
              const missedReveal = finished && !found
              const revealed = found || missedReveal
              const waveDelay = `${(dailyQuestion.answers.length - 1 - index) * 70}ms`
              const slotWaveActive = boardFx?.kind === "success"
              const slotHit = boardFx?.kind === "success" && boardFx.answerIndex === index

              // Scan animation states
              const isScanTarget = scanRow === index
              const isScanHit = isScanTarget && scanDataRef.current?.matchRow === index

              // Slot color: scan states take priority
              let slotColor: string
              if (isScanHit) {
                slotColor = "bg-emerald-500/30 border-solid border-emerald-400/60 text-white"
              } else if (isScanTarget) {
                slotColor = "bg-yellow-500/20 border-dashed border-yellow-400/50 text-yellow-200"
              } else if (missedReveal) {
                slotColor = "bg-yellow-500/20 border-dashed border-yellow-300/70 text-yellow-100"
              } else if (revealed) {
                slotColor = "gradient-card-success border-solid border-emerald-400/60 text-white"
              } else {
                slotColor = "bg-slate-900 border-slate-400 text-slate-200"
              }

              return (
                <li
                  key={dailyQuestion.answers[index].value}
                  style={{ ["--ilk10-wave-delay" as string]: waveDelay }}
                  className={`relative flex items-center gap-3 overflow-hidden rounded-lg px-4 py-3 border transition-colors duration-150 ${slotColor} ${slotWaveActive ? "ilk10-slot-wave" : ""} ${slotHit ? "ilk10-slot-hit" : ""}`}
                >
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md font-mono text-sm font-bold transition-colors duration-150 ${
                      isScanHit
                        ? "bg-emerald-800 text-white"
                      : isScanTarget
                          ? "bg-amber-950 text-amber-100"
                          : missedReveal
                            ? "bg-amber-950 text-amber-100"
                          : revealed
                            ? "bg-black/25 text-emerald-100"
                            : "bg-slate-800 text-slate-100"
                    }`}
                  >
                    {index + 1}
                  </span>
                  <span className={`min-w-0 flex-1 break-words text-base ${isScanHit ? "font-bold" : "font-semibold"}`}>
                    {revealed
                      ? (answer.displayValue ?? answer.value)
                      : <><span aria-hidden="true">• • •</span><span className="sr-only">Boş</span></>}
                  </span>
                  {revealed && (
                    <span
                      className={`inline-flex max-w-[46%] shrink-0 items-center gap-1.5 rounded-md border px-2 py-1 text-right text-xs font-bold tabular-nums ${
                        found
                          ? "border-emerald-300/60 bg-black/25 text-emerald-50"
                          : "border-dashed border-yellow-300/70 bg-yellow-950/60 text-yellow-100"
                      }`}
                    >
                      <StatusGlyph status={found ? "correct" : "wrong"} size="sm" className="text-current" />
                      <span className="sr-only">{found ? "Doğru" : "Kaçırıldı"}</span>
                      <span className="min-w-0 break-words">{answer.scoreLabel?.trim() || (found ? "+1 puan" : "0 puan")}</span>
                    </span>
                  )}
                </li>
              )
            })}
          </ul>
          {finished && board.otherAnswers.length > 0 && (
            <details className="mt-3 px-2 text-sm text-slate-200">
              <summary className="cursor-pointer font-semibold">Eşitlikten kabul edilen diğer yanıtlar</summary>
              <ul className="mt-2 space-y-1">
                {board.otherAnswers.map((answer) => (
                  <li key={answer.value} className="flex justify-between gap-2">
                    <span>{answer.displayValue ?? answer.value}</span>
                    <span className="text-right tabular-nums">{answer.scoreLabel}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>

        {/* Prompt below board */}
        <p className="text-balance text-slate-300 text-base text-center px-2 leading-snug mx-auto pt-3 pb-1">
          {dailyQuestion.prompt}
        </p>

        {/* Input area */}
        <div className="mt-2 flex flex-col gap-2">
          <Combobox
            label={`${getEntityTypeLabel(dailyQuestion.entityType)} ara`}
            labelClassName="capitalize"
            value={guess}
            onValueChange={setGuess}
            options={autocompleteSuggestions}
            getOptionKey={(suggestion) => suggestion.id}
            onSelect={chooseSuggestion}
            onSubmitFreeText={() => submitGuess()}
            disabled={interactionLocked}
            inputRef={inputRef}
            placeholder={`${getEntityTypeLabel(dailyQuestion.entityType)} ara...`}
            inputClassName="h-12 rounded-xl glass px-4 py-0 text-base text-white placeholder:text-slate-400 border-white/10 focus:border-emerald-400 focus:ring-2 focus:ring-emerald-400/50 disabled:opacity-50"
            listboxClassName="mt-2 glass-light rounded-xl border border-white/10 p-1.5 flex max-h-52 flex-col gap-1 overflow-y-auto shadow-none bg-transparent"
            optionClassName={(active) =>
              `w-full rounded-lg px-3 py-2.5 text-left text-base transition-colors ${
                active ? "bg-emerald-500/20 text-white" : "text-slate-200 hover:bg-white/5"
              }`
            }
            renderOption={(suggestion) => highlightMatch(suggestion.labelWithMeta, guess)}
            action={
              <Button
                onClick={() => submitGuess()}
                disabled={interactionLocked}
                className="h-12 rounded-xl px-6 text-base font-bold border border-emerald-400/30 active:scale-[0.97]"
              >
                Tahmin
              </Button>
            }
          />
          <StatusMessage
            as="p"
            variant="status"
            preserveSpace
            className="min-h-[1.25rem] text-balance text-center text-sm tabular-nums text-slate-200"
          >
            {!finished && !activePool
              ? activePool === null ? "Liste yüklenemedi." : "Liste yükleniyor..."
              : feedbackText}
          </StatusMessage>
          {!finished && activePool === null && (
            <Button type="button" onClick={() => setAutocompleteRetryCount((count) => count + 1)}>
              Tekrar Dene
            </Button>
          )}
        </div>
          </>
        )}
    </PageShell>
  )
}

export default function Ilk10Page() {
  return <Ilk10GamePage />
}
