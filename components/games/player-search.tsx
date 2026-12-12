"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { type PlayerOption, type SearchSource, usePlayerIndex, useSearch } from "@/lib/games/client"
import { scrollIntoViewRespectingMotion } from "@/lib/utils"

type Props = {
  onSelect: (player: PlayerOption) => void
  source?: SearchSource
  // "years" shows only the season span, and only for duplicate names.
  hints?: "full" | "years"
  disabled?: boolean
  autoFocus?: boolean
  placeholder?: string
  // Ids left out of the results.
  exclude?: number[]
}

export function PlayerSearch({
  onSelect,
  source = "players",
  hints = "full",
  disabled,
  autoFocus,
  placeholder = "Oyuncu ara",
  exclude,
}: Props) {
  const { players, error } = usePlayerIndex(source)
  const [query, setQuery] = useState("")
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const excluded = exclude?.join(",") ?? ""
  const pool = useMemo(() => {
    if (!players || !excluded) return players
    const skip = new Set(excluded.split(",").map(Number))
    return players.filter((player) => !skip.has(player.id))
  }, [players, excluded])
  const results = useSearch(pool, query)

  useEffect(() => setActive(0), [query])

  // Focus once the input can take it: it is disabled until the list has loaded.
  const enabled = Boolean(players) && !disabled
  useEffect(() => {
    if (autoFocus && enabled) inputRef.current?.focus()
  }, [autoFocus, enabled])

  const choose = (player: PlayerOption) => {
    setQuery("")
    onSelect(player)
  }

  return (
    <div className="w-full">
      <input
        ref={inputRef}
        type="text"
        value={query}
        disabled={disabled || !players}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault()
            setActive((index) => Math.min(index + 1, results.length - 1))
          } else if (event.key === "ArrowUp") {
            event.preventDefault()
            setActive((index) => Math.max(index - 1, 0))
          } else if (event.key === "Enter" && results[active]) {
            event.preventDefault()
            choose(results[active])
          }
        }}
        onFocus={(event) => {
          const target = event.target
          setTimeout(() => scrollIntoViewRespectingMotion(target, { block: "start" }), 300)
        }}
        placeholder={players ? placeholder : error ?? "Yükleniyor..."}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        className="w-full scroll-mt-20 bg-slate-800/70 border border-white/15 rounded-xl px-4 py-3 text-base text-white placeholder-slate-500 focus:outline-none focus:border-emerald-500/60 disabled:opacity-60"
      />
      {results.length > 0 && (
        <ul className="mt-1 w-full max-h-72 overflow-y-auto rounded-xl border border-white/10 bg-slate-900/95 shadow-2xl">
          {results.map((player, index) => (
            <li key={player.id}>
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(player)}
                className={`w-full text-left px-4 py-2.5 flex flex-col ${index === active ? "bg-emerald-600/30" : "hover:bg-white/5"}`}
              >
                <span className="text-sm text-white font-medium">{player.name}</span>
                {hints === "full" ? (
                  <span className="text-[11px] text-slate-400">{player.hint}</span>
                ) : player.duplicate ? (
                  <span className="text-[11px] text-slate-400">{player.hint.split(" · ").at(-1)}</span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
