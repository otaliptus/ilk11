"use client"

import Image from "next/image"
import { HomeLink } from "@/components/ui/home-link"

interface DifficultySelectionProps {
  onSelect: (difficulty: "easy" | "hard") => void
  descriptions?: {
    easy: string
    hard: string
  } | null
}

export function DifficultySelectionModal({ onSelect, descriptions }: DifficultySelectionProps & { open?: boolean }) {
  return <DifficultySelection onSelect={onSelect} descriptions={descriptions} />
}

export function DifficultySelection({ onSelect, descriptions }: DifficultySelectionProps) {
  return (
    <div className="relative flex-1 flex flex-col items-center justify-center px-4 pt-14 pb-8 animate-in fade-in duration-500 motion-reduce:animate-none motion-reduce:duration-0">
      {/* Pitch circle decoration */}
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none overflow-hidden">
        <div className="w-[min(80vw,400px)] aspect-square rounded-full border border-white/[0.04]" />
        <div className="absolute w-[min(40vw,200px)] aspect-square rounded-full border border-white/[0.03]" />
      </div>

      <HomeLink native className="absolute top-3 left-3 z-20 backdrop-blur-sm" />

      {/* Content */}
      <div className="relative z-10 flex flex-col items-center gap-6 w-full max-w-xs">
        {/* Logo area */}
        <div className="flex flex-col items-center gap-3">
          <div className="relative">
            <Image
              src="/new_ball.svg"
              alt=""
              width={56}
              height={56}
              className="h-14 w-14 rounded-lg drop-shadow-[0_0_12px_rgba(33,168,156,0.35)]"
              priority
            />
          </div>
          <h1 className="text-4xl font-extrabold text-white tracking-tight font-mono">
            İlk 11!
          </h1>
          <p className="text-slate-400 text-sm tracking-wide">
            Zorluk seviyesi seç
          </p>
          {descriptions && (
            <div className="flex flex-col items-center gap-1 text-center text-[11px] text-slate-300/90">
              <span>Kolay: {descriptions.easy}</span>
              <span>Zor: {descriptions.hard}</span>
            </div>
          )}
        </div>

        {/* Buttons */}
        <div className="flex gap-3 w-full mt-2">
          <button
            onClick={() => onSelect("easy")}
            className="flex-1 group relative py-5 rounded-xl bg-emerald-700/80 hover:bg-emerald-600/70 border border-emerald-400/30 hover:border-emerald-400/50 text-white transition-all duration-200 flex flex-col items-center gap-1.5 active:scale-[0.97]"
          >
            <span aria-hidden="true" className="text-lg leading-none">🟢</span>
            <span className="text-base font-bold tracking-wide">Kolay</span>
            <span className="text-[11px] font-normal text-emerald-100">Büyük kulüpler</span>
          </button>

          <button
            onClick={() => onSelect("hard")}
            className="flex-1 group relative py-5 rounded-xl bg-red-700/50 hover:bg-red-600/60 border border-red-500/30 hover:border-red-500/50 text-white transition-all duration-200 flex flex-col items-center gap-1.5 active:scale-[0.97]"
          >
            <span aria-hidden="true" className="text-lg leading-none">🔴</span>
            <span className="text-base font-bold tracking-wide">Zor</span>
            <span className="text-[11px] font-normal text-red-100">Diğer takımlar</span>
          </button>
        </div>
      </div>
    </div>
  )
}
