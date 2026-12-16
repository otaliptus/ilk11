"use client"

import { type MutableRefObject, type Ref, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Combobox } from "@/components/ui/combobox"
import { excludePlayersById, type PlayerOption, type SearchSource, usePlayerIndex, useSearch } from "@/lib/games/client"
import { searchKey } from "@/lib/games/normalize"
import { scrollIntoViewRespectingMotion } from "@/lib/utils"

type Props = {
  onSelect: (player: PlayerOption) => void
  onQueryChange?: () => void
  source?: SearchSource
  // "years" shows a career span for duplicate names, plus position when spans coincide.
  hints?: "full" | "years"
  overlay?: boolean
  disabled?: boolean
  autoFocus?: boolean | "if-unfocused"
  label?: string
  placeholder?: string
  // Ids left out of the results.
  exclude?: number[]
  inputRef?: Ref<HTMLInputElement>
}

function matchStatus(count: number, value: string, open: boolean) {
  if (!value.trim()) return ""
  if (searchKey(value).length < 2) return "En az 2 harf yaz."
  if (!count) return "Sonuç bulunamadı."
  return open ? `${count} sonuç` : ""
}

export function PlayerSearch({
  onSelect,
  onQueryChange,
  source = "players",
  hints = "full",
  disabled,
  overlay = false,
  autoFocus,
  label,
  placeholder = "Oyuncu ara",
  exclude,
  inputRef,
}: Props) {
  const [query, setQuery] = useState("")
  const { players, error, loading, ready = Boolean(players) } = usePlayerIndex(source, query)
  const internalInputRef = useRef<HTMLInputElement | null>(null)
  const mergedInputRef = useCallback(
    (node: HTMLInputElement | null) => {
      internalInputRef.current = node
      if (typeof inputRef === "function") {
        inputRef(node)
      } else if (inputRef && "current" in inputRef) {
        ;(inputRef as MutableRefObject<HTMLInputElement | null>).current = node
      }
    },
    [inputRef]
  )
  const excluded = exclude?.join(",") ?? ""
  const pool = useMemo(() => {
    if (!players || !excluded) return players
    const skip = new Set(excluded.split(",").map(Number))
    return excludePlayersById(players, skip)
  }, [players, excluded])
  // A common first name can have dozens of matches. The combobox renders long lists in batches.
  const showAllMatches = source === "players" || source === "duello-players" || source === "avrupa-players"
  const results = useSearch(pool, query, showAllMatches ? Infinity : undefined)

  // Focus once the input can take it: it is disabled until the list is ready.
  const enabled = ready && !disabled
  useEffect(() => {
    const input = internalInputRef.current
    if (!input || !autoFocus || !enabled) return
    // A timed round may start while the player is reading the previous round.
    if (autoFocus === "if-unfocused" && !document.activeElement?.contains(input)) return
    if (overlay && window.matchMedia("(pointer: coarse)").matches) return
    input.focus({ preventScroll: overlay })
  }, [autoFocus, enabled, overlay])

  const choose = (player: PlayerOption) => {
    setQuery("")
    onSelect(player)
  }

  return (
    <Combobox
      label={label ?? placeholder}
      value={query}
      onValueChange={(value) => {
        setQuery(value)
        onQueryChange?.()
      }}
      options={results}
      getOptionKey={(player) => player.id}
      onSelect={choose}
      disabled={disabled || !ready}
      inputRef={mergedInputRef}
      placeholder={ready ? placeholder : error ?? "Yükleniyor..."}
      fitViewport={overlay ? "overlay" : showAllMatches}
      showStatus={overlay || showAllMatches || !!error}
      getStatusMessage={
        error ? () => error : loading || !ready ? () => "Liste yükleniyor..." : showAllMatches ? matchStatus : undefined
      }
      onFocus={(event) => {
        if (showAllMatches || overlay) return
        const target = event.target
        setTimeout(() => {
          if (document.activeElement === target) scrollIntoViewRespectingMotion(target, { block: "start" })
        }, 300)
      }}
      labelClassName={overlay ? "min-w-0 flex-1 truncate" : undefined}
      inputClassName="scroll-mt-20"
      renderOption={(player) => (
        <>
          <span className="text-sm text-white font-medium">{player.name}</span>
          {player.hint && (hints === "full" || player.duplicate) ? (
            <span className="text-[11px] text-slate-400">
              {hints === "full" ? player.hint : player.hint.split(" · ").at(-1)}
            </span>
          ) : null}
        </>
      )}
    />
  )
}
