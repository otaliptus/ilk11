import type { SearchSource } from "@/lib/games/client"
import type { NewGameKey } from "@/lib/games/types"

type GameMeta = {
  title: string
  path: string
  subtitle: string
  maxScore: number
  // "tries": the stored score is maxScore + 1 - tries used, shown as tries used out of maxScore.
  scoreAs?: "tries"
  // Home page tile colours.
  tile: string
  // Search index prefetched by GameShell on mount.
  searchSource?: SearchSource
  // Hidden from the home page and closed for play.
  off?: boolean
}

// Shared by Düello, Kesişim, Köprü and Alfabe. The existing URL also works for older clients.
export const CLUB_PLAYERS = "duello-players"
export const CUP_RULE = "Türkiye Kupası'nda takımın ligi fark etmez."

export const NEW_GAMES: Record<NewGameKey, GameMeta> = {
  kesisim: {
    title: "Kesişim",
    path: "/kesisim",
    subtitle: "İki takımda da oynayan oyuncu",
    maxScore: 9,
    tile: "bg-violet-700/50 hover:bg-violet-600/60 border-violet-400/30 hover:border-violet-400/50",
    searchSource: CLUB_PLAYERS,
  },
  kariyer: {
    title: "Kariyer",
    path: "/kariyer",
    subtitle: "Kulüplerinden oyuncuyu bul",
    maxScore: 6,
    scoreAs: "tries",
    tile: "bg-amber-700/50 hover:bg-amber-600/60 border-amber-400/30 hover:border-amber-400/50",
    searchSource: "players",
  },
  hangisi: {
    title: "Hangisi",
    path: "/hangisi",
    subtitle: "Hangisinin sayısı daha fazla",
    maxScore: 10,
    tile: "bg-rose-700/50 hover:bg-rose-600/60 border-rose-400/30 hover:border-rose-400/50",
  },
  hoca: {
    title: "Kadro",
    path: "/kadro",
    subtitle: "Kadrodan takımı bul",
    maxScore: 6,
    scoreAs: "tries",
    tile: "bg-teal-700/50 hover:bg-teal-600/60 border-teal-400/30 hover:border-teal-400/50",
    searchSource: "teams",
  },
  kopru: {
    title: "Köprü",
    path: "/kopru",
    subtitle: "İki oyuncuyu takım arkadaşlarıyla bağla",
    maxScore: 6,
    tile: "bg-indigo-700/50 hover:bg-indigo-600/60 border-indigo-400/30 hover:border-indigo-400/50",
    searchSource: CLUB_PLAYERS,
  },
  fazlalik: {
    title: "Fazlalık",
    path: "/fazlalik",
    subtitle: "Dört oyuncudan fazlalığı bul",
    maxScore: 5,
    tile: "bg-orange-700/50 hover:bg-orange-600/60 border-orange-400/30 hover:border-orange-400/50",
  },
  kac: {
    title: "Kaç",
    path: "/kac",
    subtitle: "Puanı, golü, bonservisi tahmin et",
    maxScore: 10,
    tile: "bg-sky-700/50 hover:bg-sky-600/60 border-sky-400/30 hover:border-sky-400/50",
  },
  hedef: {
    title: "Hedef",
    path: "/hedef",
    subtitle: "Üç oyuncuyla hedef sayıya ulaş",
    maxScore: 100,
    tile: "bg-cyan-700/50 hover:bg-cyan-600/60 border-cyan-400/30 hover:border-cyan-400/50",
    searchSource: "players",
    off: true,
  },
  bulmaca: {
    title: "Bulmaca",
    path: "/bulmaca",
    subtitle: "Oyuncu soyadlarıyla bulmaca",
    maxScore: 8,
    tile: "bg-lime-700/50 hover:bg-lime-600/60 border-lime-400/30 hover:border-lime-400/50",
  },
  kim: {
    title: "Kim",
    path: "/kim",
    subtitle: "Gizli oyuncuyu 8 tahminde bul",
    maxScore: 8,
    scoreAs: "tries",
    tile: "bg-pink-700/50 hover:bg-pink-600/60 border-pink-400/30 hover:border-pink-400/50",
    searchSource: "players",
  },
  alfabe: {
    title: "Alfabe",
    path: "/alfabe",
    subtitle: "Her harfe kulübün bir oyuncusu",
    maxScore: 10,
    tile: "bg-blue-700/50 hover:bg-blue-600/60 border-blue-400/30 hover:border-blue-400/50",
    searchSource: CLUB_PLAYERS,
  },
}

export const NEW_GAME_KEYS = Object.keys(NEW_GAMES) as NewGameKey[]

export const OPEN_GAME_KEYS = NEW_GAME_KEYS.filter((key) => !NEW_GAMES[key].off)

export const SHARE_ORIGIN = "https://play.otaliptus.com"

export function formatScore(game: NewGameKey, score: number): string {
  const { maxScore, scoreAs } = NEW_GAMES[game]
  if (scoreAs === "tries") return score === 0 ? `X/${maxScore}` : `${maxScore + 1 - score}/${maxScore}`
  return `${score}/${maxScore}`
}

export function isNewGameKey(value: unknown): value is NewGameKey {
  return typeof value === "string" && value in NEW_GAMES
}
