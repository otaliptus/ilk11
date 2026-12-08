import type { Metadata } from "next"
import { KesisimGame } from "@/components/games/kesisim-game"

export const metadata: Metadata = { title: "Kesişim" }

export default function KesisimPage() {
  return <KesisimGame />
}
