import type { Metadata } from "next"
import { NEW_GAMES } from "@/lib/games/meta"
import { HocaGame } from "@/components/games/hoca-game"

export const metadata: Metadata = { title: NEW_GAMES.hoca.title }

export default function KadroPage() {
  return <HocaGame />
}
