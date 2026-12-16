"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { getTurkeyDateKey } from "@/lib/date"
import { foldName, searchKey } from "@/lib/games/normalize"
import type { DailyPuzzle, NewGameKey, PlayerIndexRow, RankedPlayerRow } from "@/lib/games/types"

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

export type IndexedPlayer = PlayerOption & { key: string; words: string[]; order?: number; byCareer?: true }

export type SearchSource = "players" | "coaches" | "teams" | "nations" | "duello-players" | "avrupa-players" | "avrupa-teams"
export type ShardedSearchSource = "avrupa-players"

export function isShardedSource(source: SearchSource | null): source is ShardedSearchSource {
  return source === "avrupa-players"
}

export function playerShardKey(query: string): string | null {
  const first = foldName(query)[0]
  return first && first >= "A" && first <= "Z" ? first.toLowerCase() : null
}

const turkishCollator = new Intl.Collator("tr")
const compareByName = (a: IndexedPlayer, b: IndexedPlayer) => turkishCollator.compare(a.name, b.name)
const uniqueIdPools = new WeakSet<IndexedPlayer[]>()

export function buildPlayerIndex(rows: PlayerIndexRow[], options?: { presorted?: boolean }): IndexedPlayer[] {
  const len = rows.length
  const seenIds = new Set<number>()
  let uniqueIds = true
  if (options?.presorted) {
    const indexed = new Array<IndexedPlayer>(len)
    let i = 0
    while (i < len) {
      const name = rows[i][1]
      let end = i + 1
      let nonAlias = rows[i][3] ? 0 : 1
      while (end < len && rows[end][1] === name) {
        if (!rows[end][3]) nonAlias += 1
        end += 1
      }
      const duplicate = nonAlias > 1
      for (let j = i; j < end; j += 1) {
        const [id, rowName, hint = "", alias] = rows[j]
        if (uniqueIds) {
          if (seenIds.has(id)) uniqueIds = false
          else seenIds.add(id)
        }
        const folded = foldName(alias ?? rowName)
        indexed[j] = {
          id,
          name: rowName,
          hint,
          duplicate,
          key: folded.indexOf(" ") === -1 ? folded : folded.replace(/ /g, ""),
          words: folded.split(" "),
          order: j,
        }
      }
      i = end
    }
    if (uniqueIds) uniqueIdPools.add(indexed)
    return indexed
  }

  const counts = new Map<string, number>()
  for (const [, name, , alias] of rows) if (!alias) counts.set(name, (counts.get(name) ?? 0) + 1)
  const indexed: IndexedPlayer[] = rows.map(([id, name, hint = "", alias]) => {
    if (uniqueIds) {
      if (seenIds.has(id)) uniqueIds = false
      else seenIds.add(id)
    }
    const folded = foldName(alias ?? name)
    return {
      id,
      name,
      hint,
      duplicate: (counts.get(name) ?? 0) > 1,
      key: folded.indexOf(" ") === -1 ? folded : folded.replace(/ /g, ""),
      words: folded.split(" "),
    }
  })
  indexed.sort(compareByName)
  for (let i = 0; i < indexed.length; i += 1) indexed[i].order = i
  if (uniqueIds) uniqueIdPools.add(indexed)
  return indexed
}

// Player exports have one row per ID and a hint exactly when the display name is shared.
// Namesakes need not be adjacent in career order. Team aliases still use buildPlayerIndex.
export function buildRankedPlayerIndex(rows: (PlayerIndexRow | RankedPlayerRow)[]): IndexedPlayer[] {
  const indexed = rows.map(([id, name, third, fourth], i): IndexedPlayer => {
    const hint = (typeof third === "number" ? fourth : third) ?? ""
    const folded = foldName(name)
    return {
      id, name, hint, duplicate: Boolean(hint),
      key: folded.replace(/ /g, ""),
      words: folded.split(" "),
      order: typeof third === "number" ? third : i,
      byCareer: true,
    }
  })
  uniqueIdPools.add(indexed)
  return indexed
}

const indexPromises = new Map<SearchSource, Promise<IndexedPlayer[]>>()
const shardPromises = new Map<string, Promise<IndexedPlayer[]>>()
const shardCache = new Map<string, IndexedPlayer[]>()

export function loadIndex(source: SearchSource): Promise<IndexedPlayer[]> {
  let promise = indexPromises.get(source)
  if (!promise) {
    promise = fetch(`/data/games/${source}.json?v=${encodeURIComponent(BUILD_ID)}`)
      .then((res) => {
        if (!res.ok) throw new Error(`Liste yüklenemedi (${res.status})`)
        return res.json() as Promise<PlayerIndexRow[]>
      })
      .then((rows) => {
        if (source === "players" || source === "duello-players" || source === "avrupa-players") {
          return buildRankedPlayerIndex(rows)
        }
        // Older exports and clients with different locale rules can disagree
        // on ordering. The rank cutoff needs a sorted pool to stay stable.
        const presorted = rows.every((row, i) => !i || turkishCollator.compare(rows[i - 1][1], row[1]) <= 0)
        return buildPlayerIndex(rows, { presorted })
      })
      .catch((err) => {
        indexPromises.delete(source)
        throw err
      })
    indexPromises.set(source, promise)
  }
  return promise
}

export function loadPlayerShard(source: ShardedSearchSource, key: string): Promise<IndexedPlayer[]> {
  const cacheKey = `${source}:${key}`
  const cached = shardCache.get(cacheKey)
  if (cached) return Promise.resolve(cached)
  let promise = shardPromises.get(cacheKey)
  if (!promise) {
    promise = fetch(`/data/games/${source}/ranked/${key}.json?v=${encodeURIComponent(BUILD_ID)}`)
      .then((res) => {
        if (!res.ok) throw new Error(`Liste yüklenemedi (${res.status})`)
        return res.json() as Promise<RankedPlayerRow[]>
      })
      .then((rows) => {
        const indexed = buildRankedPlayerIndex(rows)
        shardCache.set(cacheKey, indexed)
        return indexed
      })
      .catch((err) => {
        shardPromises.delete(cacheKey)
        throw err
      })
    shardPromises.set(cacheKey, promise)
  }
  return promise
}

export function preloadPlayerIndex(source: SearchSource | null) {
  if (!source || isShardedSource(source)) return
  void loadIndex(source).catch(() => {})
}

// Restore the original tie order before applying the rank cutoff in searchPlayers.
export function combinePlayerShards(prefix: IndexedPlayer[], infix: IndexedPlayer[]): IndexedPlayer[] {
  if (!infix.length) return prefix
  const result: IndexedPlayer[] = []
  let i = 0
  let j = 0
  while (i < prefix.length && j < infix.length) {
    const comparison = prefix[i].byCareer && infix[j].byCareer
      ? prefix[i].order! - infix[j].order!
      : compareByName(prefix[i], infix[j])
    result.push(comparison <= 0 ? prefix[i++] : infix[j++])
  }
  const combined = result.concat(prefix.slice(i), infix.slice(j))
  if (uniqueIdPools.has(prefix) && uniqueIdPools.has(infix)) {
    // A player can appear in both otherwise unique pools. Keep aliases available
    // for ranking, and only skip deduplication if the IDs are disjoint.
    const [small, large] = prefix.length < infix.length ? [prefix, infix] : [infix, prefix]
    const ids = new Set(small.map((player) => player.id))
    if (!large.some((player) => ids.has(player.id))) uniqueIdPools.add(combined)
  }
  return combined
}

export function excludePlayersById(players: IndexedPlayer[], excludeIds: ReadonlySet<number>): IndexedPlayer[] {
  if (excludeIds.size === 0) return players
  const filtered = players.filter((player) => !excludeIds.has(player.id))
  if (uniqueIdPools.has(players)) uniqueIdPools.add(filtered)
  return filtered
}

// null waits: nothing is loaded until the source is known.
// For sharded sources (e.g. avrupa-players), shards load lazily on the first typed character.
export function usePlayerIndex(source: SearchSource | null = "players", query?: string) {
  const sharded = isShardedSource(source)
  const shardKey = sharded ? playerShardKey(query ?? "") : null
  const pair = sharded ? searchKey(query ?? "").slice(0, 2).toLowerCase() : ""
  const infixKey = /^[a-z]{2}$/.test(pair) ? pair : null
  const cacheKey = infixKey ?? shardKey

  const [players, setPlayers] = useState<IndexedPlayer[] | null>(null)
  const [loadedShard, setLoadedShard] = useState<{ key: string; rows: IndexedPlayer[] } | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!source || sharded) return
    let cancelled = false
    setError(null)
    setPlayers(null)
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
  }, [source, sharded])

  useEffect(() => {
    if (!sharded || !source || !shardKey || !cacheKey) return
    let cancelled = false
    setError(null)
    const prefix = loadPlayerShard(source, shardKey)
    const result = infixKey
      ? Promise.all([prefix, loadPlayerShard(source, infixKey)]).then(([a, b]) => combinePlayerShards(a, b))
      : prefix
    result
      .then((rows) => {
        if (!cancelled) setLoadedShard({ key: cacheKey, rows })
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Liste yüklenemedi")
      })
    return () => {
      cancelled = true
    }
  }, [sharded, source, shardKey, infixKey, cacheKey])

  if (sharded) {
    const active = loadedShard?.key === cacheKey ? loadedShard.rows : []
    // Let the player keep typing while the shard for the new query arrives.
    const loading = Boolean(cacheKey && loadedShard?.key !== cacheKey && !error)
    return { players: active, error: cacheKey ? error : null, ready: true, loading }
  }

  return { players, error, ready: Boolean(players) }
}

function matchesWords(words: string[], parts: string[]): boolean {
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i]
    let matched = false
    for (let j = 0; j < words.length; j += 1) {
      if (words[j].startsWith(part)) {
        matched = true
        break
      }
    }
    if (!matched) return false
  }
  return true
}

export function searchPlayers(players: IndexedPlayer[], query: string, limit = 8): PlayerOption[] {
  if (!(limit > 0) || players.length === 0) return []
  const folded = foldName(query)
  const singleWord = folded.indexOf(" ") === -1
  const key = singleWord ? folded : folded.replace(/ /g, "")
  if (key.length < 2) return []
  const presorted = players[0].order !== undefined
  // For a player, a surname prefix is as useful as a first name. Only an
  // exact full name jumps ahead of other prefixes in the built career order.
  const wordRank = players[0].byCareer ? 1 : 2
  const uniqueIds = presorted && uniqueIdPools.has(players)
  const buckets: [IndexedPlayer[], IndexedPlayer[], IndexedPlayer[], IndexedPlayer[]] = [[], [], [], []]
  const bucketIds =
    presorted && !uniqueIds
      ? [new Set<number>(), new Set<number>(), new Set<number>(), new Set<number>()]
      : null
  let maxRank = 3

  if (singleWord) {
    const keyLen = key.length
    for (let i = 0; i < players.length; i += 1) {
      const player = players[i]
      const idx = player.key.indexOf(key)
      if (idx < 0) continue

      let rank = -1
      if (idx === 0) {
        if (player.key.length === keyLen) {
          rank = 0
        } else if (maxRank >= 1) {
          rank = 1
        }
      } else if (maxRank >= wordRank) {
        const words = player.words
        for (let j = 1; j < words.length; j += 1) {
          if (words[j].startsWith(key)) {
            rank = wordRank
            break
          }
        }
        if (rank < 0 && maxRank >= 3) {
          rank = 3
        }
      }
      if (rank < 0) continue

      if (bucketIds) {
        const seen = bucketIds[rank]
        if (seen.has(player.id)) continue
        seen.add(player.id)
      }
      buckets[rank].push(player)
      if (presorted && buckets[rank].length === limit) {
        maxRank = rank - 1
        if (maxRank < 0) break
      }
    }
  } else {
    const parts = folded.split(" ")
    for (let i = 0; i < players.length; i += 1) {
      const player = players[i]
      let rank = -1
      if (player.key === key) {
        rank = 0
      } else if (maxRank >= 1 && player.key.startsWith(key)) {
        rank = 1
      } else if (maxRank >= wordRank && matchesWords(player.words, parts)) {
        rank = wordRank
      } else if (maxRank >= 3 && player.key.includes(key)) {
        rank = 3
      }
      if (rank < 0) continue

      if (bucketIds) {
        const seen = bucketIds[rank]
        if (seen.has(player.id)) continue
        seen.add(player.id)
      }
      buckets[rank].push(player)
      if (presorted && buckets[rank].length === limit) {
        maxRank = rank - 1
        if (maxRank < 0) break
      }
    }
  }

  // Teams list old names as extra rows with the same id; keep the best one.
  const options: PlayerOption[] = []
  const seen = uniqueIds ? null : new Set<number>()
  for (let rank = 0; rank < 4 && options.length < limit; rank += 1) {
    const bucket = buckets[rank]
    if (bucket.length === 0) continue
    if (!presorted && bucket.length > 1) bucket.sort(compareByName)
    for (let i = 0; i < bucket.length; i += 1) {
      const { id, name, hint, duplicate } = bucket[i]
      if (seen?.has(id)) continue
      seen?.add(id)
      options.push({ id, name, hint, duplicate })
      if (options.length === limit) break
    }
  }
  return options
}

export function useSearch(players: IndexedPlayer[] | null, query: string, limit?: number) {
  return useMemo(() => (players ? searchPlayers(players, query, limit) : []), [players, query, limit])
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
