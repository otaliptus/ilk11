"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { getTurkeyDateKey } from "@/lib/date"
import { foldName, searchKey } from "@/lib/games/normalize"
import type { DailyPuzzle, NewGameKey, PlayerIndexRow } from "@/lib/games/types"

const BUILD_ID = process.env.NEXT_PUBLIC_BUILD_ID ?? "dev"
const DEVICE_KEY = "games_device_id"

export function useDailyPuzzle<G extends NewGameKey>(game: G) {
  const [daily, setDaily] = useState<DailyPuzzle<G> | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    const dateKey = getTurkeyDateKey(new Date())
    fetch(`/data/games/${game}/${dateKey}.json?v=${encodeURIComponent(BUILD_ID)}`)
      .then((res) => {
        if (!res.ok) throw new Error(`Oyun yüklenemedi (${res.status})`)
        return res.json() as Promise<DailyPuzzle<G>>
      })
      .then((payload) => {
        if (cancelled) return
        if (payload.game !== game || payload.dateKey !== dateKey) throw new Error("Oyun yüklenemedi")
        setDaily(payload)
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Oyun yüklenemedi")
      })
    return () => {
      cancelled = true
    }
  }, [game])

  return { daily, error }
}

// Loads state for `key` and writes every update back immediately.
export function useStoredState<T>(key: string | null, initial: () => T) {
  const [state, setState] = useState<T>(initial)
  const [loadedKey, setLoadedKey] = useState<string | null>(null)

  useEffect(() => {
    if (!key) return
    let next = initial()
    try {
      const raw = localStorage.getItem(key)
      if (raw) next = JSON.parse(raw) as T
    } catch {
      // ignore broken storage
    }
    setState(next)
    setLoadedKey(key)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const update = useCallback(
    (next: T) => {
      setState(next)
      if (!key) return
      try {
        localStorage.setItem(key, JSON.stringify(next))
      } catch {
        // ignore storage errors
      }
    },
    [key]
  )

  return { state, setState: update, ready: key !== null && loadedKey === key }
}

export type PlayerOption = { id: number; name: string; hint: string; duplicate: boolean }

type IndexedPlayer = PlayerOption & { key: string; words: string[] }

export type SearchSource = "players" | "coaches" | "teams" | "duello-players" | "avrupa-players" | "avrupa-teams"

const indexPromises = new Map<SearchSource, Promise<IndexedPlayer[]>>()

function loadIndex(source: SearchSource): Promise<IndexedPlayer[]> {
  let promise = indexPromises.get(source)
  if (!promise) {
    promise = fetch(`/data/games/${source}.json?v=${encodeURIComponent(BUILD_ID)}`)
      .then((res) => {
        if (!res.ok) throw new Error(`Liste yüklenemedi (${res.status})`)
        return res.json() as Promise<PlayerIndexRow[]>
      })
      .then((rows) => {
        const counts = new Map<string, number>()
        for (const [, name, , alias] of rows) if (!alias) counts.set(name, (counts.get(name) ?? 0) + 1)
        return rows.map(([id, name, hint, alias]) => ({
          id,
          name,
          hint,
          duplicate: (counts.get(name) ?? 0) > 1,
          key: searchKey(alias ?? name),
          words: foldName(alias ?? name).split(" "),
        }))
      })
      .catch((err) => {
        indexPromises.delete(source)
        throw err
      })
    indexPromises.set(source, promise)
  }
  return promise
}

export function preloadPlayerIndex(source: SearchSource | null) {
  if (!source) return
  void loadIndex(source).catch(() => {})
}

// null waits: nothing is loaded until the source is known.
export function usePlayerIndex(source: SearchSource | null = "players") {
  const [players, setPlayers] = useState<IndexedPlayer[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!source) return
    let cancelled = false
    loadIndex(source)
      .then((rows) => {
        if (!cancelled) setPlayers(rows)
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Liste yüklenemedi")
      })
    return () => {
      cancelled = true
    }
  }, [source])

  return { players, error }
}

export function searchPlayers(players: IndexedPlayer[], query: string, limit = 8): PlayerOption[] {
  const folded = foldName(query)
  const key = folded.replace(/ /g, "")
  if (key.length < 2) return []
  const parts = folded.split(" ")
  const ranked: Array<[number, IndexedPlayer]> = []
  for (const player of players) {
    let rank = -1
    if (player.key === key) rank = 0
    else if (player.key.startsWith(key)) rank = 1
    else if (parts.every((part) => player.words.some((word) => word.startsWith(part)))) rank = 2
    else if (player.key.includes(key)) rank = 3
    if (rank >= 0) ranked.push([rank, player])
  }
  ranked.sort((a, b) => a[0] - b[0] || a[1].name.localeCompare(b[1].name, "tr"))
  // Teams list old names as extra rows with the same id; keep the best one.
  const options: PlayerOption[] = []
  for (const [, { id, name, hint, duplicate }] of ranked) {
    if (options.length === limit) break
    if (!options.some((option) => option.id === id)) options.push({ id, name, hint, duplicate })
  }
  return options
}

export function useSearch(players: IndexedPlayer[] | null, query: string) {
  return useMemo(() => (players ? searchPlayers(players, query) : []), [players, query])
}

export function getDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_KEY)
    if (existing) return existing
    const created = crypto.randomUUID()
    localStorage.setItem(DEVICE_KEY, created)
    return created
  } catch {
    return crypto.randomUUID()
  }
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const area = document.createElement("textarea")
    area.value = text
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand("copy")
    document.body.removeChild(area)
    return ok
  }
}
