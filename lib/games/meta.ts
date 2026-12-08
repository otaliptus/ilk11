import type { NewGameKey } from "@/lib/games/types"

export const NEW_GAMES: Record<NewGameKey, { title: string; path: string; maxScore: number; subtitle: string }> = {
  kesisim: { title: "Kesişim", path: "/kesisim", maxScore: 9, subtitle: "İki takımda da oynayan oyuncu" },
  kariyer: { title: "Kariyer", path: "/kariyer", maxScore: 6, subtitle: "Kulüplerinden oyuncuyu bul" },
  hangisi: { title: "Hangisi", path: "/hangisi", maxScore: 10, subtitle: "Hangisinin sayısı daha fazla" },
  hoca: { title: "Hoca", path: "/hoca", maxScore: 4, subtitle: "Kadrodan teknik direktörü bul" },
}

export const NEW_GAME_KEYS = Object.keys(NEW_GAMES) as NewGameKey[]

export const SHARE_ORIGIN = "https://play.otaliptus.com"

// Kariyer stores 7 - guesses so higher is better; show it as guesses used.
export function formatScore(game: NewGameKey, score: number): string {
  if (game === "kariyer") return score === 0 ? "X/6" : `${7 - score}/6`
  return `${score}/${NEW_GAMES[game].maxScore}`
}

export function isNewGameKey(value: unknown): value is NewGameKey {
  return typeof value === "string" && value in NEW_GAMES
}
