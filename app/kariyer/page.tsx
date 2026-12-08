import type { Metadata } from "next"
import { KariyerGame } from "@/components/games/kariyer-game"

export const metadata: Metadata = { title: "Kariyer" }

export default function KariyerPage() {
  return <KariyerGame />
}
