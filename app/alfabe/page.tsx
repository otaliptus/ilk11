import type { Metadata } from "next"
import { AlfabeGame } from "@/components/games/alfabe-game"

export const metadata: Metadata = { title: "Alfabe" }

export default function AlfabePage() {
  return <AlfabeGame />
}
