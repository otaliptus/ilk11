import type { Metadata } from "next"
import { HocaGame } from "@/components/games/hoca-game"

export const metadata: Metadata = { title: "Hoca" }

export default function HocaPage() {
  return <HocaGame />
}
