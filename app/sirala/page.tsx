import type { Metadata } from "next"
import { SiralaGame } from "@/components/games/sirala-game"

export const metadata: Metadata = { title: "Sırala" }

export default function SiralaPage() {
  return <SiralaGame />
}
