export type Ilk10EntityType = "player" | "coach" | "referee" | "team"
export type Ilk10QuestionStatus = "live" | "draft" | "retired"

export type Ilk10QuestionCategory =
  | "club-overlap"
  | "all-time"
  | "derby"
  | "title-race"
  | "europe"
  | "season-stats"

export interface Ilk10Candidate {
  value: string
  displayValue?: string
  scoreLabel?: string
  entityId?: string
  aliases?: string[]
  sourceIds?: Record<string, string>
}

export interface Ilk10Answer extends Ilk10Candidate {
  /** Only on the first tied slot. Any of these names can fill a slot from here through #10. */
  cutoffAlternatives?: Ilk10Candidate[]
}

export interface Ilk10Question {
  id: string
  status?: Ilk10QuestionStatus
  prompt: string
  shortLabel: string
  entityType: Ilk10EntityType
  category: Ilk10QuestionCategory
  answers: Ilk10Answer[]
  sourceLabel: string
  sourceUrl?: string
  note?: string
  designExample?: boolean
}

export interface Ilk10GuessEvent {
  guess: string
  normalizedGuess: string
  entityId?: string
  correct: boolean
  answerIndex?: number
  candidateIndex?: number
  timestamp: string
}

export interface Ilk10StoredState {
  foundIndexes: number[]
  missCount: number
  guessEvents: Ilk10GuessEvent[]
  completedAt?: string
}
