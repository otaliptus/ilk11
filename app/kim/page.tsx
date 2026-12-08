import type { Metadata } from "next"
import { KimGame } from "@/components/games/kim-game"

export const metadata: Metadata = { title: "Kim" }

export default function KimPage() {
  return <KimGame />
}
