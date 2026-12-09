import type { Metadata } from "next"
import { BulmacaGame } from "@/components/games/bulmaca-game"

export const metadata: Metadata = { title: "Bulmaca" }

export default function BulmacaPage() {
  return <BulmacaGame />
}
