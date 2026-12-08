import type { NewGameKey } from "@/lib/games/types"

type GameMeta = {
  title: string
  path: string
  subtitle: string
  maxScore: number
  // "tries": the stored score is maxScore + 1 - tries used, shown as tries used out of maxScore.
  // "count": shown as a plain count, for games whose daily maximum varies.
  scoreAs?: "tries" | "count"
  // Home page tile colours.
  tile: string
}

export const NEW_GAMES: Record<NewGameKey, GameMeta> = {
  kesisim: {
    title: "Kesişim",
    path: "/kesisim",
    subtitle: "İki takımda da oynayan oyuncu",
    maxScore: 9,
    tile: "bg-violet-700/50 hover:bg-violet-600/60 border-violet-400/30 hover:border-violet-400/50",
  },
  kariyer: {
    title: "Kariyer",
    path: "/kariyer",
    subtitle: "Kulüplerinden oyuncuyu bul",
    maxScore: 6,
    scoreAs: "tries",
    tile: "bg-amber-700/50 hover:bg-amber-600/60 border-amber-400/30 hover:border-amber-400/50",
  },
  hangisi: {
    title: "Hangisi",
    path: "/hangisi",
    subtitle: "Hangisinin sayısı daha fazla",
    maxScore: 10,
    tile: "bg-rose-700/50 hover:bg-rose-600/60 border-rose-400/30 hover:border-rose-400/50",
  },
  hoca: {
    title: "Hoca",
    path: "/hoca",
    subtitle: "Kadrodan takımı bul",
    maxScore: 5,
    scoreAs: "tries",
    tile: "bg-teal-700/50 hover:bg-teal-600/60 border-teal-400/30 hover:border-teal-400/50",
  },
  kopru: {
    title: "Köprü",
    path: "/kopru",
    subtitle: "İki oyuncuyu takım arkadaşlarıyla bağla",
    maxScore: 6,
    scoreAs: "tries",
    tile: "bg-indigo-700/50 hover:bg-indigo-600/60 border-indigo-400/30 hover:border-indigo-400/50",
  },
  fazlalik: {
    title: "Fazlalık",
    path: "/fazlalik",
    subtitle: "Dört oyuncudan fazlalığı bul",
    maxScore: 5,
    tile: "bg-orange-700/50 hover:bg-orange-600/60 border-orange-400/30 hover:border-orange-400/50",
  },
  sirala: {
    title: "Sırala",
    path: "/sirala",
    subtitle: "Takımları sezon sonu sırasına diz",
    maxScore: 4,
    scoreAs: "tries",
    tile: "bg-lime-700/50 hover:bg-lime-600/60 border-lime-400/30 hover:border-lime-400/50",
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
  },
  esle: {
    title: "Eşle",
    path: "/esle",
    subtitle: "Oyuncuyu en çok oynadığı kulüple eşle",
    maxScore: 3,
    scoreAs: "tries",
    tile: "bg-fuchsia-700/50 hover:bg-fuchsia-600/60 border-fuchsia-400/30 hover:border-fuchsia-400/50",
  },
  kim: {
    title: "Kim",
    path: "/kim",
    subtitle: "Gizli oyuncuyu 8 tahminde bul",
    maxScore: 8,
    scoreAs: "tries",
    tile: "bg-pink-700/50 hover:bg-pink-600/60 border-pink-400/30 hover:border-pink-400/50",
  },
  alfabe: {
    title: "Alfabe",
    path: "/alfabe",
    subtitle: "Her harfe kulübün bir oyuncusu",
    maxScore: 10,
    tile: "bg-blue-700/50 hover:bg-blue-600/60 border-blue-400/30 hover:border-blue-400/50",
  },
  hafta: {
    title: "Hafta",
    path: "/hafta",
    subtitle: "Geçmiş bir haftanın maçlarını tahmin et",
    maxScore: 10,
    scoreAs: "count",
    tile: "bg-red-700/50 hover:bg-red-600/60 border-red-400/30 hover:border-red-400/50",
  },
}

export const NEW_GAME_KEYS = Object.keys(NEW_GAMES) as NewGameKey[]

export const SHARE_ORIGIN = "https://play.otaliptus.com"

export function formatScore(game: NewGameKey, score: number): string {
  const { maxScore, scoreAs } = NEW_GAMES[game]
  if (scoreAs === "tries") return score === 0 ? `X/${maxScore}` : `${maxScore + 1 - score}/${maxScore}`
  if (scoreAs === "count") return `${score} doğru`
  return `${score}/${maxScore}`
}

export function isNewGameKey(value: unknown): value is NewGameKey {
  return typeof value === "string" && value in NEW_GAMES
}
