import type { Metadata } from "next"
import { HedefGame } from "@/components/games/hedef-game"

export const metadata: Metadata = { title: "Hedef" }

export default function HedefPage() {
  return <HedefGame />
}
