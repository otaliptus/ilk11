import type { Metadata } from "next"
import { EsleGame } from "@/components/games/esle-game"

export const metadata: Metadata = { title: "Eşle" }

export default function EslePage() {
  return <EsleGame />
}
