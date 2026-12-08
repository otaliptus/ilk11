import type { Metadata } from "next"
import { FazlalikGame } from "@/components/games/fazlalik-game"

export const metadata: Metadata = { title: "Fazlalık" }

export default function FazlalikPage() {
  return <FazlalikGame />
}
