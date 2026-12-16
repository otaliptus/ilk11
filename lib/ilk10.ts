import type { Ilk10Answer, Ilk10GuessEvent, Ilk10Question, Ilk10StoredState } from "@/types/ilk10"
import { GAME_TIME_ZONE, getTurkeyDateKey, getTurkeyDayIndex } from "@/lib/date"
import { ILK10_MERGED_PLAYER_IDS } from "@/data/ilk10/player-corrections"
import { ILK10_SHARE_DOMAIN } from "@/lib/routes"

const MAX_LIVES = 5
const NON_REPEATING_ROTATION_EPOCH = "2026-04-13"
const POST_HISTORY_ROTATION_EPOCH = "2026-04-28"
const VERIFIED_RESEARCH_ROLLOUT_DATE = "2026-04-22"
const ILK10_STATUS_ROLLOUT_DATE = "2026-04-28"
const ILK10_PLAYED_HISTORY_ROLLOUT_DATE = "2026-04-28"
const ILK10_FUTURE_QUESTION_ROLLOUT_DATE = "2026-04-29"

const ILK10_FUTURE_QUESTION_IDS = new Set([
  "verified-penalty-most-pen-scored-since-2000",
  "verified-transfers-big4-record-domestic-arrivals",
  "verified-transfers-big4-to-europe-top5-record-departures",
])

// One-day features replace a single pick without entering the regular rotation.
const ILK10_FEATURES: Record<string, string> = {
  "2026-12-16": "verified-seasonal-topscorers-2026-27",
}
const FEATURE_IDS = new Set(Object.values(ILK10_FEATURES))

export const ILK10_DATE_OVERRIDES: Record<string, string> = {
  ...ILK10_FEATURES,
  "2026-04-12": "super-lig-title-coaches",
  "2026-04-16": "fbref-range-2016-2022-goals",
  "2026-04-17": "turkish-cup-winning-teams",
  "2026-04-22": "current-club-longest-serving-players",
  "2026-04-28": "fbref-range-2011-2016-goals",
}

export const ILK10_DATE_INSERTIONS: Record<string, string> = {
  "2026-04-18": "fenerbahce-most-points-dropped-since-2020",
  "2026-04-20": "burak-yilmaz-most-played-teammates",
  "2026-04-27": "fb-gs-derby-scorers-since-2000",
}

const ILK10_LIVE_QUESTION_IDS = new Set([
  "super-lig-title-coaches",
  "turkish-icons-total-goals",
  "turkish-derby-referees",
  "big-four-bench-travelers",
  "turkish-super-cup-winning-coaches",
  "turkish-cup-winning-teams",
  "fenerbahce-most-points-dropped-since-2020",
  "burak-yilmaz-most-played-teammates",
  "current-club-longest-serving-players",
])

const ILK10_EXCLUDED_LIVE_QUESTION_IDS = new Set([
  "fbref-range-2001-2006-assists",
  "fbref-range-2001-2006-goals",
])

const ILK10_POST_ROLLOUT_EXCLUDED_QUESTION_IDS = new Set([
  "fbref-2023-2024-assists",
  "fbref-range-2016-2022-goals",
  "fbref-2025-2026-goals",
])

export const ILK10_PLAYED_QUESTION_HISTORY: Record<string, string[]> = {
  "2026-02-08": ["turkish-derby-referees"],
  "2026-04-16": ["fbref-range-2016-2022-goals"],
  "2026-04-17": ["turkish-cup-winning-teams"],
  "2026-04-18": ["fenerbahce-most-points-dropped-since-2020"],
  "2026-04-19": ["fbref-range-2016-2022-assists"],
  "2026-04-20": ["burak-yilmaz-most-played-teammates"],
  "2026-04-21": ["fbref-2023-2024-goals", "fbref-2025-2026-goals"],
  "2026-04-22": ["current-club-longest-serving-players"],
  "2026-04-23": ["fbref-2024-2025-assists"],
  "2026-04-24": ["fbref-2022-2023-goals"],
  "2026-04-25": ["verified-transfers-bjk-record-sales"],
  "2026-04-26": ["fbref-range-2006-2011-assists"],
  "2026-04-27": ["fb-gs-derby-scorers-since-2000"],
}

const ILK10_OWNER_REPORTED_PLAYED_QUESTION_IDS = new Set([
  "verified-era-windows-topscorers-5y",
])

const ILK10_PLAYED_QUESTION_IDS = new Set([
  ...Object.values(ILK10_PLAYED_QUESTION_HISTORY).flat(),
  ...Array.from(ILK10_OWNER_REPORTED_PLAYED_QUESTION_IDS),
])

const ILK10_LIVE_STAT_SUFFIXES = ["-assists", "-goals"]

type Ilk10CycleBucket = "manual" | "goals" | "assists" | "transfers" | "staff" | "appearances" | "other"

// NFD removes the usual accents. These letters need an explicit ASCII spelling.
const SPECIAL_LETTERS: Record<string, string> = {
  ı: "I", Æ: "AE", æ: "AE", Ø: "O", ø: "O", Ł: "L", ł: "L", Đ: "D", đ: "D",
}

function isResearchVerifiedQuestion(question: Ilk10Question): boolean {
  return /^Research verified/i.test(question.sourceLabel)
}

export function isAllowedLiveQuestion(question: Ilk10Question): boolean {
  if (ILK10_EXCLUDED_LIVE_QUESTION_IDS.has(question.id)) {
    return false
  }

  if (ILK10_LIVE_QUESTION_IDS.has(question.id)) {
    return true
  }

  if (isResearchVerifiedQuestion(question)) {
    return true
  }

  if (
    question.category === "season-stats" &&
    ILK10_LIVE_STAT_SUFFIXES.some((suffix) => question.id.endsWith(suffix))
  ) {
    return true
  }

  const searchableText = `${question.shortLabel} ${question.prompt}`
  return /\bGoals\b/i.test(searchableText) ||
    /\bAssists\b/i.test(searchableText)
}

export function getLiveIlk10QuestionsForDate(
  questions: Ilk10Question[],
  date: Date = new Date()
): Ilk10Question[] {
  const dateKey = getTurkeyDateKey(date)
  const insertedQuestionId = ILK10_DATE_INSERTIONS[dateKey]
  const includeResearch = dateKey >= VERIFIED_RESEARCH_ROLLOUT_DATE
  const excludeRecurringIds = dateKey >= VERIFIED_RESEARCH_ROLLOUT_DATE
  const enforceQuestionStatus = dateKey >= ILK10_STATUS_ROLLOUT_DATE
  const excludePlayedHistory = dateKey >= ILK10_PLAYED_HISTORY_ROLLOUT_DATE
  const includeFutureQuestionIds = dateKey >= ILK10_FUTURE_QUESTION_ROLLOUT_DATE

  return questions.filter((question) => {
    if (enforceQuestionStatus && (question.status ?? "live") !== "live") {
      return false
    }

    if (enforceQuestionStatus && FEATURE_IDS.has(question.id)) {
      return !question.designExample && ILK10_FEATURES[dateKey] === question.id
    }

    if (!includeFutureQuestionIds && ILK10_FUTURE_QUESTION_IDS.has(question.id)) {
      return false
    }

    if (insertedQuestionId && question.id === insertedQuestionId && !question.designExample) {
      return true
    }

    if (question.designExample || !isAllowedLiveQuestion(question)) {
      return false
    }

    if (!includeResearch && isResearchVerifiedQuestion(question)) {
      return false
    }

    if (excludeRecurringIds && ILK10_POST_ROLLOUT_EXCLUDED_QUESTION_IDS.has(question.id)) {
      return false
    }

    if (excludePlayedHistory && ILK10_PLAYED_QUESTION_IDS.has(question.id)) {
      return false
    }

    return true
  })
}

export function normalizeIlk10Answer(input: string): string {
  if (/^[\x00-\x7f]*$/.test(input)) return input.toUpperCase().replace(/[^A-Z0-9]/g, "")
  return input.normalize("NFD")
    .replace(/[ıÆæØøŁłĐđ]/g, (letter) => SPECIAL_LETTERS[letter])
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
}

function fnv1a32(input: string): number {
  let hash = 0x811c9dc5
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = Math.imul(state ^ (state >>> 15), state | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

function buildQuestionOrder(questions: Ilk10Question[], rng: () => number): Ilk10Question[] {
  const orderedQuestions = [...questions]
  for (let index = orderedQuestions.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(rng() * (index + 1))
    ;[orderedQuestions[index], orderedQuestions[swapIndex]] = [orderedQuestions[swapIndex], orderedQuestions[index]]
  }
  return orderedQuestions
}

function getIlk10CycleBucket(question: Ilk10Question): Ilk10CycleBucket {
  const searchableText = `${question.id} ${question.shortLabel} ${question.prompt}`.toLocaleLowerCase("tr-TR")

  if (
    question.id.endsWith("-goals") ||
    /gol|topscorer|scorer|torschutzen|torschuetzen/.test(searchableText)
  ) {
    return "goals"
  }

  if (question.id.endsWith("-assists") || /asist|assist/.test(searchableText)) {
    return "assists"
  }

  if (/transfer|satış|satis|giden|gelen|pahalı|pahali|kârlı|karli/.test(searchableText)) {
    return "transfers"
  }

  if (/hoca|coach|teknik direktör|teknik direktor|manager/.test(searchableText)) {
    return "staff"
  }

  if (/maça çıkan|maca cikan|forma|caps|apps|appearance|süre|sure|serving|teammate/.test(searchableText)) {
    return "appearances"
  }

  if (isResearchVerifiedQuestion(question) || ILK10_LIVE_QUESTION_IDS.has(question.id)) {
    return "manual"
  }

  return "other"
}

function parseEpochDayIndex(epochDateKey: string): number {
  const [epochYear, epochMonth, epochDay] = epochDateKey.split("-").map(Number)
  return Math.floor(Date.UTC(epochYear, epochMonth - 1, epochDay) / 86_400_000)
}

function countInsertionsBeforeDate(
  dateKey: string,
  questionIdInsertions: Record<string, string>
): number {
  return Object.keys(questionIdInsertions).filter((insertionDateKey) => insertionDateKey < dateKey).length
}

function pickLegacyIlk10Question(questions: Ilk10Question[], dateKey: string): Ilk10Question {
  const seed = fnv1a32(`${GAME_TIME_ZONE}:${dateKey}:ilk10`)
  const rng = mulberry32(seed)
  return questions[Math.floor(rng() * questions.length)]
}

const POST_ROLLOUT_SHUFFLE_SALT = "v2"

function buildCycleQuestionOrder(questions: Ilk10Question[], cycleIndex: number): Ilk10Question[] {
  const saltSuffix = questions.some(isResearchVerifiedQuestion) ? `:${POST_ROLLOUT_SHUFFLE_SALT}` : ""
  const rng = mulberry32(fnv1a32(`${GAME_TIME_ZONE}:ilk10:cycle:${cycleIndex}${saltSuffix}`))
  const bucketQueues: Record<Exclude<Ilk10CycleBucket, "other">, Ilk10Question[]> = {
    manual: buildQuestionOrder(
      questions.filter((question) => getIlk10CycleBucket(question) === "manual"),
      rng
    ),
    goals: buildQuestionOrder(
      questions.filter((question) => getIlk10CycleBucket(question) === "goals"),
      rng
    ),
    assists: buildQuestionOrder(
      questions.filter((question) => getIlk10CycleBucket(question) === "assists"),
      rng
    ),
    transfers: buildQuestionOrder(
      questions.filter((question) => getIlk10CycleBucket(question) === "transfers"),
      rng
    ),
    staff: buildQuestionOrder(
      questions.filter((question) => getIlk10CycleBucket(question) === "staff"),
      rng
    ),
    appearances: buildQuestionOrder(
      questions.filter((question) => getIlk10CycleBucket(question) === "appearances"),
      rng
    ),
  }

  const fallbackQuestions = buildQuestionOrder(
    questions.filter((question) => getIlk10CycleBucket(question) === "other"),
    rng
  )

  const pattern: Array<keyof typeof bucketQueues> = [
    "goals",
    "transfers",
    "assists",
    "staff",
    "appearances",
    "manual",
  ]
  const orderedQuestions: Ilk10Question[] = []
  let previousBucket: keyof typeof bucketQueues | null = null
  let patternCursor = 0

  while (
    pattern.some((candidateBucket) => bucketQueues[candidateBucket].length > 0)
  ) {
    let nextBucket: keyof typeof bucketQueues | null = null

    for (let offset = 0; offset < pattern.length; offset += 1) {
      const candidateBucket = pattern[(patternCursor + offset) % pattern.length]
      if (bucketQueues[candidateBucket].length === 0) {
        continue
      }
      if (candidateBucket === previousBucket) {
        continue
      }

      nextBucket = candidateBucket
      patternCursor = (patternCursor + offset + 1) % pattern.length
      break
    }

    if (!nextBucket) {
      nextBucket = pattern.find((candidateBucket) => bucketQueues[candidateBucket].length > 0) ?? null
      if (!nextBucket) {
        break
      }
      patternCursor = (pattern.indexOf(nextBucket) + 1) % pattern.length
    }

    const nextQuestion = bucketQueues[nextBucket].shift()
    if (!nextQuestion) {
      continue
    }

    orderedQuestions.push(nextQuestion)
    previousBucket = nextBucket
  }

  return [...orderedQuestions, ...fallbackQuestions]
}

function avoidCycleBoundaryRepeat(
  cycleQuestions: Ilk10Question[],
  previousCycleQuestions: Ilk10Question[]
): Ilk10Question[] {
  if (cycleQuestions.length <= 1 || previousCycleQuestions.length === 0) {
    return cycleQuestions
  }

  const previousCycleLastId = previousCycleQuestions[previousCycleQuestions.length - 1].id
  if (cycleQuestions[0].id !== previousCycleLastId) {
    return cycleQuestions
  }

  const swapIndex = cycleQuestions.findIndex((question) => question.id !== previousCycleLastId)
  if (swapIndex <= 0) {
    return cycleQuestions
  }

  const adjusted = [...cycleQuestions]
  ;[adjusted[0], adjusted[swapIndex]] = [adjusted[swapIndex], adjusted[0]]
  return adjusted
}

function pickNonRepeatingIlk10Question(
  questions: Ilk10Question[],
  dayIndex: number,
  epochDayIndex: number
): Ilk10Question {
  if (questions.length === 1) {
    return questions[0]
  }

  const rotationDay = dayIndex - epochDayIndex
  const cycleLength = questions.length
  const cycleIndex = Math.floor(rotationDay / cycleLength)
  const indexInCycle = rotationDay % cycleLength

  let cycleQuestions = buildCycleQuestionOrder(questions, cycleIndex)
  if (indexInCycle === 0 && cycleIndex > 0) {
    const previousCycleQuestions = buildCycleQuestionOrder(questions, cycleIndex - 1)
    cycleQuestions = avoidCycleBoundaryRepeat(cycleQuestions, previousCycleQuestions)
  }

  return cycleQuestions[indexInCycle]
}

export function pickDailyIlk10Question(
  questions: Ilk10Question[],
  date = new Date(),
  questionIdOverrides: Record<string, string> = {},
  questionIdInsertions: Record<string, string> = {}
): { question: Ilk10Question; dayIndex: number; dateKey: string } {
  if (questions.length === 0) {
    throw new Error("No ilk10 questions configured")
  }

  const dayIndex = getTurkeyDayIndex(date)
  const dateKey = getTurkeyDateKey(date)
  const overrideQuestionId = questionIdOverrides[dateKey]
  if (overrideQuestionId) {
    const overriddenQuestion = questions.find((question) => question.id === overrideQuestionId)
    if (overriddenQuestion) {
      return {
        question: overriddenQuestion,
        dayIndex,
        dateKey,
      }
    }
  }

  const insertionQuestionId = questionIdInsertions[dateKey]
  if (insertionQuestionId) {
    const insertedQuestion = questions.find((question) => question.id === insertionQuestionId)
    if (insertedQuestion) {
      return {
        question: insertedQuestion,
        dayIndex,
        dateKey,
      }
    }
  }

  const rotationEpoch =
    dateKey >= ILK10_PLAYED_HISTORY_ROLLOUT_DATE
      ? POST_HISTORY_ROTATION_EPOCH
      : NON_REPEATING_ROTATION_EPOCH
  const epochDayIndex =
    parseEpochDayIndex(rotationEpoch) - countInsertionsBeforeDate(rotationEpoch, questionIdInsertions)
  const shiftedDayIndex = dayIndex - countInsertionsBeforeDate(dateKey, questionIdInsertions)

  let question: Ilk10Question

  if (shiftedDayIndex < epochDayIndex) {
    question = pickLegacyIlk10Question(questions, dateKey)
  } else {
    question = pickNonRepeatingIlk10Question(questions, shiftedDayIndex, epochDayIndex)
  }

  return {
    question,
    dayIndex,
    dateKey,
  }
}

export function getIlk10QuestionCacheToken(question: Ilk10Question): string {
  const fingerprint = [
    question.id,
    question.shortLabel,
    question.prompt,
    question.entityType,
    question.category,
    ...(question.belowCutoff ? [JSON.stringify(question.belowCutoff)] : []),
    ...question.answers.map((answer) =>
      [
        answer.value,
        answer.displayValue ?? "",
        answer.scoreLabel ?? "",
        answer.entityId ?? "",
        ...(answer.aliases ?? []),
        ...(answer.cutoffAlternatives ? [JSON.stringify(answer.cutoffAlternatives)] : []),
      ].join("|")
    ),
  ].join("::")

  return fnv1a32(fingerprint).toString(36)
}

export function getIlk10StorageKey(questionId: string, dateKey: string, cacheToken?: string): string {
  return cacheToken
    ? `ilk10:${questionId}:${dateKey}:${cacheToken}`
    : `ilk10:${questionId}:${dateKey}`
}

export function createInitialIlk10State(): Ilk10StoredState {
  return {
    foundIndexes: [],
    missCount: 0,
    guessEvents: [],
  }
}

export function getRemainingLives(state: Ilk10StoredState): number {
  return Math.max(0, MAX_LIVES - state.missCount)
}

export function isIlk10Solved(question: Ilk10Question, state: Ilk10StoredState): boolean {
  return state.foundIndexes.length >= question.answers.length
}

export function isIlk10Finished(question: Ilk10Question, state: Ilk10StoredState): boolean {
  return isIlk10Solved(question, state) || getRemainingLives(state) === 0
}

// The first row tied at the cutoff carries the additional eligible names.
// Keep ten scoring slots even if more than ten different answers qualify.
export function getIlk10Candidates(answers: Ilk10Answer[]): Ilk10Answer[] {
  const extras = answers.find((answer) => answer.cutoffAlternatives?.length)?.cutoffAlternatives
  return extras ? [...answers, ...extras] : answers
}

export function getIlk10Board(answers: Ilk10Answer[], state: Ilk10StoredState) {
  const candidates = getIlk10Candidates(answers)
  const slots = [...answers]
  for (const event of state.guessEvents) {
    if (!event.correct || event.answerIndex === undefined || event.candidateIndex === undefined) continue
    const candidate = candidates[event.candidateIndex]
    if (slots[event.answerIndex] && candidate) slots[event.answerIndex] = candidate
  }
  return { slots, otherAnswers: candidates.filter((answer) => !slots.includes(answer)) }
}

export function matchIlk10Candidate(
  candidates: Ilk10Answer[],
  normalizedGuess: string,
  guessedEntityId?: string
): number {
  if (guessedEntityId) {
    const canonical = ILK10_MERGED_PLAYER_IDS.get(guessedEntityId) ?? guessedEntityId
    const byId = candidates.findIndex(({ entityId }) =>
      entityId && (ILK10_MERGED_PLAYER_IDS.get(entityId) ?? entityId) === canonical
    )
    if (byId >= 0) return byId
  }

  const matches = (answer: Ilk10Answer) => !guessedEntityId || !answer.entityId || answer.entityId === guessedEntityId
  const byName = candidates.findIndex((answer) => matches(answer) && normalizeIlk10Answer(answer.value) === normalizedGuess)
  if (byName >= 0) return byName
  const aliases = candidates.flatMap((answer, index) =>
    matches(answer) && answer.aliases?.some((alias) => normalizeIlk10Answer(alias) === normalizedGuess) ? [index] : []
  )
  return aliases.length === 1 ? aliases[0] : -1
}

export function getIlk10MissDetails(question: Ilk10Question, event: Ilk10GuessEvent) {
  if (event.correct || !question.belowCutoff) return null

  // Keep the entire scoring pool separate from the rest of the table.
  // Read the current data on reload, including old guesses without an ID.
  const { entries, zeroLabel } = question.belowCutoff
  const index = matchIlk10Candidate(entries, event.normalizedGuess, event.entityId)
  const entry = entries[index]
  const name = entry?.displayValue ?? entry?.value ?? event.guess
  const scoreLabel = entry?.scoreLabel ?? zeroLabel
  return { name, scoreLabel }
}

export function applyIlk10Guess(
  question: Ilk10Question,
  state: Ilk10StoredState,
  rawGuess: string,
  date = new Date(),
  guessedEntityId?: string
): {
  nextState: Ilk10StoredState
  guessEvent: Ilk10GuessEvent | null
  status: "empty" | "duplicate" | "cutoff-full" | "correct" | "incorrect"
} {
  const normalizedGuess = normalizeIlk10Answer(rawGuess)
  if (!normalizedGuess) {
    return { nextState: state, guessEvent: null, status: "empty" }
  }

  if (guessedEntityId) guessedEntityId = ILK10_MERGED_PLAYER_IDS.get(guessedEntityId) ?? guessedEntityId
  const candidates = getIlk10Candidates(question.answers)
  const candidateIndex = matchIlk10Candidate(candidates, normalizedGuess, guessedEntityId)
  // Older saves can have only the typed name. Recover an ID for below-cutoff
  // guesses so trying the same player under a different name costs no life.
  if (candidateIndex < 0 && !guessedEntityId && question.belowCutoff) {
    const { entries } = question.belowCutoff
    guessedEntityId = entries[matchIlk10Candidate(entries, normalizedGuess)]?.entityId
  }
  const duplicateGuess = state.guessEvents.some((event) =>
    (candidateIndex >= 0 && event.candidateIndex === candidateIndex) ||
    (guessedEntityId && event.entityId ? event.entityId === guessedEntityId : event.normalizedGuess === normalizedGuess)
  )
  if (duplicateGuess) {
    return { nextState: state, guessEvent: null, status: "duplicate" }
  }

  let answerIndex = candidateIndex
  if (candidateIndex >= question.answers.length || state.foundIndexes.includes(candidateIndex)) {
    const cutoff = question.answers.findIndex((answer) => answer.cutoffAlternatives?.length)
    if (cutoff < 0 || candidateIndex < cutoff) {
      return { nextState: state, guessEvent: null, status: "duplicate" }
    }
    answerIndex = question.answers.findIndex((_, index) => index >= cutoff && !state.foundIndexes.includes(index))
    if (answerIndex < 0) {
      return { nextState: state, guessEvent: null, status: "cutoff-full" }
    }
  }

  const correct = candidateIndex >= 0
  const guessEvent: Ilk10GuessEvent = {
    guess: rawGuess.trim(),
    normalizedGuess,
    entityId: guessedEntityId,
    correct,
    ...(correct ? { answerIndex, candidateIndex } : {}),
    timestamp: date.toISOString(),
  }

  const nextState: Ilk10StoredState = {
    ...state,
    foundIndexes: correct
      ? [...state.foundIndexes, answerIndex].sort((left, right) => left - right)
      : state.foundIndexes,
    missCount: correct ? state.missCount : state.missCount + 1,
    guessEvents: [...state.guessEvents, guessEvent],
  }

  if (isIlk10Finished(question, nextState) && !nextState.completedAt) {
    nextState.completedAt = date.toISOString()
  }

  return { nextState, guessEvent, status: correct ? "correct" : "incorrect" }
}

// Re-score the actual guesses, since ranks, eligible names and even the
// outcome of a previously finished game can change after a correction.
export function rehydrateIlk10State(question: Ilk10Question, storedState: Ilk10StoredState): Ilk10StoredState {
  let state = createInitialIlk10State()
  for (const event of storedState.guessEvents) {
    if (isIlk10Finished(question, state)) break
    if (typeof event?.guess !== "string") continue
    const timestamp = Date.parse(event.timestamp)
    const date = Number.isFinite(timestamp) ? new Date(timestamp) : new Date()
    // Older synthetic keys identified a row rather than the person. Some team
    // rows also stored one shared name, but the ID records the club chosen.
    const entityId = typeof event.entityId === "string" && !event.entityId.startsWith("answer:")
      ? event.entityId
      : undefined
    let guess = event.guess
    if (question.entityType === "team" && entityId?.startsWith("team:")) {
      const candidates = getIlk10Candidates(question.answers)
      const selected = matchIlk10Candidate(candidates, entityId.slice("team:".length))
      if (selected >= 0) guess = candidates[selected].value
    }
    state = applyIlk10Guess(question, state, guess, date, entityId).nextState
  }
  return state
}

export function buildIlk10ShareText(
  question: Ilk10Question,
  state: Ilk10StoredState,
  gameNumber: number
): string {
  const foundSet = new Set(state.foundIndexes)
  const slotEmojis = ["1️⃣", "2️⃣", "3️⃣", "4️⃣", "5️⃣", "6️⃣", "7️⃣", "8️⃣", "9️⃣", "🔟"]
  const answerLine = question.answers
    .map((_, index) => (foundSet.has(index) ? slotEmojis[index] ?? "✅" : "❌"))
    .join("")
  const guessesLeft = getRemainingLives(state)
  const expandedShortLabel = question.shortLabel.replace(
    /^(\d{4})-(\d{2}|\d{4})\s+(.+)$/,
    (_, startYearText: string, endYearText: string, suffix: string) => {
      const startYear = Number(startYearText)
      if (!Number.isInteger(startYear)) {
        return question.shortLabel
      }

      let endYear = Number(endYearText)
      if (!Number.isInteger(endYear)) {
        return question.shortLabel
      }

      if (endYearText.length === 2) {
        endYear += Math.floor(startYear / 100) * 100
        if (endYear < startYear) {
          endYear += 100
        }
      }

      return `${startYear} - ${endYear} ${suffix}`
    }
  )
  const shareUrl = /^https?:\/\//.test(ILK10_SHARE_DOMAIN) ? ILK10_SHARE_DOMAIN : `https://${ILK10_SHARE_DOMAIN}`

  return [
    shareUrl,
    `Top10 #${gameNumber}`,
    expandedShortLabel,
    `Skor: ${state.foundIndexes.length}/10 - ${guessesLeft} hak kaldı`,
    answerLine,
  ].join("\n")
}

export function getIlk10StatusMessage(status: ReturnType<typeof applyIlk10Guess>["status"]): string {
  switch (status) {
    case "empty":
      return "Bir tahmin yaz."
    case "duplicate":
      return "Bu tahmini daha önce yaptın."
    case "cutoff-full":
      return "Doğru, ama bu sıradaki tüm yerler dolu."
    case "correct":
      return "Doğru!"
    case "incorrect":
      return "Listede yok."
    default:
      return ""
  }
}

export const ILK10_MAX_LIVES = MAX_LIVES
