import { normalizePlayerName } from "@/lib/utils"
import type { PlayerData, PlayerState } from "@/types/game"

export type WordleLetterStatus = "default" | "correct" | "present" | "absent"
export type WordleTileStatus = "empty" | "correct" | "present" | "absent"

export interface PlayerStatCounts {
  goals: number
  assists: number
  yellowCards: number
  redCards: number
  substitutions: number
}

export function getPlayerStatCounts(player: PlayerData): PlayerStatCounts {
  const hasColoredCardData =
    typeof player.yellowCards === "number" || typeof player.redCards === "number"
  const legacyCardCount = player.cards ?? 0
  const yellowCards = hasColoredCardData
    ? (player.yellowCards ?? 0)
    : legacyCardCount > 0
      ? 1
      : 0
  const redCards = hasColoredCardData
    ? (player.redCards ?? 0)
    : legacyCardCount >= 2
      ? 1
      : 0

  return {
    goals: player.goals ?? 0,
    assists: player.assists ?? 0,
    yellowCards,
    redCards,
    substitutions: player.substitutions ?? 0,
  }
}

export function formatPlayerNameLengthHint(name: string): string {
  return name
    .split(" ")
    .map((word) =>
      word
        .split("-")
        .map((part) => normalizePlayerName(part).length)
        .join("-")
    )
    .join(",")
}

function getPlayerCardStatus(state?: PlayerState) {
  const guessCount = state?.guesses?.length ?? 0
  const isSolved = !!state?.isComplete
  const isFailed = guessCount >= 8 && !state?.isComplete
  return { guessCount, isSolved, isFailed }
}

export function buildPlayerCardSupplementaryLabel(
  player: PlayerData,
  state?: PlayerState
): string {
  const { guessCount, isSolved, isFailed } = getPlayerCardStatus(state)
  const parts: string[] = [isSolved ? "Çözüldü" : isFailed ? "Bulunamadı" : "harf"]

  if (player.position) {
    parts.push(player.position)
  }

  if (typeof player.shirtNumber === "number" && Number.isFinite(player.shirtNumber)) {
    parts.push(`Forma ${player.shirtNumber}`)
  }

  if (isFailed || guessCount > 0) {
    parts.push(`${guessCount} tahmin`)
  }

  if (player.isCaptain) {
    parts.push("Kaptan")
  }

  const stats = getPlayerStatCounts(player)
  if (stats.goals > 0) parts.push(`${stats.goals} gol`)
  if (stats.assists > 0) parts.push(`${stats.assists} asist`)
  if (stats.yellowCards > 0) parts.push(`${stats.yellowCards} sarı kart`)
  if (stats.redCards > 0) parts.push(`${stats.redCards} kırmızı kart`)
  if (stats.substitutions > 0) parts.push(`${stats.substitutions} değişiklik`)

  return parts.join(", ")
}

export function buildPlayerCardLabel(player: PlayerData, state?: PlayerState): string {
  const { isSolved, isFailed } = getPlayerCardStatus(state)
  const visibleLabel =
    isSolved || isFailed ? player.name : formatPlayerNameLengthHint(player.name)
  const supplementaryLabel = buildPlayerCardSupplementaryLabel(player, state)

  return isSolved || isFailed
    ? `${visibleLabel}, ${supplementaryLabel}`
    : `${visibleLabel} ${supplementaryLabel}`
}

const EVALUATION_STATUS_LABELS: Record<Exclude<WordleTileStatus, "empty">, string> = {
  correct: "doğru yerde",
  present: "yanlış yerde",
  absent: "kelimede yok",
}

export function buildWordleKeyLabel(key: string, status: WordleLetterStatus): string {
  if (key === "Backspace") return "Sil"
  if (key === "Enter") return "Enter, tahmini gönder"
  if (status === "default") return `${key} harfi`
  return `${key} harfi, ${EVALUATION_STATUS_LABELS[status]}`
}

const INTERACTIVE_TARGET_SELECTOR = 'button, a, input, textarea, select, [role="button"]'
const INTERACTIVE_TAG_NAMES = new Set(["BUTTON", "A", "INPUT", "TEXTAREA", "SELECT"])

export function shouldIgnoreWordleKeyDown(event: {
  key: string
  target: EventTarget | null
}): boolean {
  if (event.key !== "Enter" && event.key !== " ") return false
  const target = event.target as
    | { tagName?: string; closest?: (selector: string) => Element | null }
    | null
  if (!target) return false
  if (typeof target.closest === "function") {
    return target.closest(INTERACTIVE_TARGET_SELECTOR) !== null
  }
  return typeof target.tagName === "string" && INTERACTIVE_TAG_NAMES.has(target.tagName.toUpperCase())
}

export function getWordleLetterStatus(
  normalizedWord: string,
  guess: string,
  position: number
): WordleTileStatus {
  const letter = guess[position]
  if (!letter) return "empty"

  const correctPositions = new Set<number>()
  const letterCounts = new Map<string, number>()

  for (const char of normalizedWord) {
    letterCounts.set(char, (letterCounts.get(char) || 0) + 1)
  }

  for (let i = 0; i < guess.length; i++) {
    if (guess[i] === normalizedWord[i]) {
      correctPositions.add(i)
      const currentCount = letterCounts.get(guess[i]) || 0
      letterCounts.set(guess[i], currentCount - 1)
    }
  }

  if (correctPositions.has(position)) {
    return "correct"
  }

  const remainingCount = letterCounts.get(letter) || 0
  if (remainingCount > 0) {
    let yellowsUsed = 0
    for (let i = 0; i < position; i++) {
      if (guess[i] === letter && !correctPositions.has(i)) {
        yellowsUsed++
      }
    }

    if (yellowsUsed < remainingCount) {
      return "present"
    }
  }

  return "absent"
}

export function buildWordleTileLabel(letter: string, status: WordleTileStatus): string {
  if (status === "empty") {
    return letter ? `${letter}, girildi` : "Boş"
  }
  return `${letter}, ${EVALUATION_STATUS_LABELS[status]}`
}

export function buildWordleRowAnnouncement(
  word: string,
  guess: string,
  rowNumber: number
): string {
  const normalizedWord = normalizePlayerName(word)
  const tileDescriptions: string[] = []
  for (let i = 0; i < guess.length; i++) {
    const status = getWordleLetterStatus(normalizedWord, guess, i)
    tileDescriptions.push(buildWordleTileLabel(guess[i], status))
  }
  return `Tahmin ${rowNumber}: ${tileDescriptions.join("; ")}`
}

export function buildIlk11PageHeading(
  gameData?: { team: string; game: string } | null
): string {
  if (gameData) {
    return `İlk 11 - ${gameData.team} - ${gameData.game}`
  }
  return "İlk 11"
}
