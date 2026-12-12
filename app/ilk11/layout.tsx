import type { Metadata } from "next"
import type { ReactNode } from "react"

export const metadata: Metadata = {
  title: "İlk 11!",
  description: "Trendyol Süper Lig maçlarının ilk 11 kadrolarını tahmin et.",
}

export default function Ilk11Layout({ children }: { children: ReactNode }) {
  return children
}
