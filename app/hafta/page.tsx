import type { Metadata } from "next"
import { HaftaGame } from "@/components/games/hafta-game"

export const metadata: Metadata = { title: "Hafta" }

export default function HaftaPage() {
  return <HaftaGame />
}
