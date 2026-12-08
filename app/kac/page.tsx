import type { Metadata } from "next"
import { KacGame } from "@/components/games/kac-game"

export const metadata: Metadata = { title: "Kaç" }

export default function KacPage() {
  return <KacGame />
}
