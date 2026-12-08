import { Suspense } from "react"
import type { Metadata } from "next"
import { DuelloGame } from "@/components/games/duello-game"

export const metadata: Metadata = { title: "Düello" }

export default function DuelloPage() {
  return (
    <Suspense>
      <DuelloGame />
    </Suspense>
  )
}
