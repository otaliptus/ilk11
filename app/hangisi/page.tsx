import type { Metadata } from "next"
import { HangisiGame } from "@/components/games/hangisi-game"

export const metadata: Metadata = { title: "Hangisi" }

export default function HangisiPage() {
  return <HangisiGame />
}
