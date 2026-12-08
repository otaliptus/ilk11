import type { Metadata } from "next"
import { KopruGame } from "@/components/games/kopru-game"

export const metadata: Metadata = { title: "Köprü" }

export default function KopruPage() {
  return <KopruGame />
}
