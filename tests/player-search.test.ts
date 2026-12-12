import { performance } from "node:perf_hooks"
import { describe, expect, it } from "vitest"
import {
  buildPlayerIndex,
  combinePlayerShards,
  excludePlayersById,
  type IndexedPlayer,
  type PlayerOption,
  searchPlayers,
} from "@/lib/games/client"
import { foldName } from "@/lib/games/normalize"
import type { PlayerIndexRow } from "@/lib/games/types"
import {
  avrupaInfixShards,
  avrupaPlayerShards,
  avrupaPlayers,
  avrupaTeams,
  loadEurope,
  withSuperligAppearances,
} from "@/pipeline/games/avrupa"
import { loadDataset, playerIndex } from "@/pipeline/games/dataset"
import { teamIndex } from "@/pipeline/games/hoca"

const turkishCollator = new Intl.Collator("tr")
const compareByName = (a: IndexedPlayer, b: IndexedPlayer) => turkishCollator.compare(a.name, b.name)

function referenceMatchesWords(words: string[], parts: string[]): boolean {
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

// Pre-optimization reference implementation of searchPlayers.
function referenceSearchPlayers(players: IndexedPlayer[], query: string, limit = 8): PlayerOption[] {
  if (!(limit > 0) || players.length === 0) return []
  const folded = foldName(query)
  const key = folded.replace(/ /g, "")
  if (key.length < 2) return []
  const parts = folded.split(" ")
  const presorted = players[0].order !== undefined
  const buckets: [IndexedPlayer[], IndexedPlayer[], IndexedPlayer[], IndexedPlayer[]] = [[], [], [], []]
  const bucketIds = presorted ? [new Set<number>(), new Set<number>(), new Set<number>(), new Set<number>()] : null
  let maxRank = 3

  for (let i = 0; i < players.length; i += 1) {
    const player = players[i]
    let rank = -1
    if (player.key === key) {
      rank = 0
    } else if (maxRank >= 1 && player.key.startsWith(key)) {
      rank = 1
    } else if (maxRank >= 2 && referenceMatchesWords(player.words, parts)) {
      rank = 2
    } else if (maxRank >= 3 && player.key.includes(key)) {
      rank = 3
    }
    if (rank < 0) continue

    if (bucketIds) {
      const seen = bucketIds[rank]
      if (seen.has(player.id)) continue
      seen.add(player.id)
      buckets[rank].push(player)
      if (buckets[rank].length === limit) {
        maxRank = rank - 1
        if (maxRank < 0) break
      }
    } else {
      buckets[rank].push(player)
    }
  }

  const options: PlayerOption[] = []
  const seen = new Set<number>()
  for (let rank = 0; rank < 4 && options.length < limit; rank += 1) {
    const bucket = buckets[rank]
    if (bucket.length === 0) continue
    if (!presorted && bucket.length > 1) bucket.sort(compareByName)
    for (let i = 0; i < bucket.length; i += 1) {
      const { id, name, hint, duplicate } = bucket[i]
      if (seen.has(id)) continue
      seen.add(id)
      options.push({ id, name, hint, duplicate })
      if (options.length === limit) break
    }
  }
  return options
}

describe("searchPlayers single-pass indexOf and unique-ID fast path", () => {
  const dataset = loadDataset(0)
  const superligRows = playerIndex(dataset)
  const superligIndex = buildPlayerIndex(superligRows, { presorted: true })
  const superligPlayersMap = new Map([...dataset.players].map(([id, player]) => [id, player.name]))

  const europe = withSuperligAppearances(loadEurope(), dataset)
  const avrupaRows = avrupaPlayers(europe, superligPlayersMap)
  const avrupaPrefixShards = avrupaPlayerShards(avrupaRows)
  const avrupaInfix = avrupaInfixShards(avrupaRows)
  const avrupaA = buildPlayerIndex(avrupaPrefixShards.a, { presorted: true })
  const avrupaAn = buildPlayerIndex(avrupaInfix.an, { presorted: true })
  const avrupaAPlusAn = combinePlayerShards(avrupaA, avrupaAn)

  const superligTeamNames = new Map([...dataset.clubs].map(([id, club]) => [id, club.name]))
  const teamsIdx = buildPlayerIndex(teamIndex(dataset))
  const avrupaTeamsIdx = buildPlayerIndex(avrupaTeams(europe, superligTeamNames))

  it("matches reference results identically across players.json for single-word, multi-word, finite, and Infinity limits", () => {
    const queries = [
      "an",
      "ar",
      "arda",
      "hakan",
      "şükür",
      "sukur",
      "il",
      "İLHAN",
      "ahmet yilmaz",
      "yilmaz ahmet",
      "hakan sukur",
      "sukur hakan",
      "de",
      "al",
      "ka",
      "mu",
      "zzzzzz",
    ]

    for (const query of queries) {
      for (const limit of [Infinity, 8, 3, 1]) {
        const actual = searchPlayers(superligIndex, query, limit)
        const expected = referenceSearchPlayers(superligIndex, query, limit)
        expect(actual.length, `count for "${query}" limit=${limit}`).toBe(expected.length)
        expect(actual, `options for "${query}" limit=${limit}`).toEqual(expected)
      }
    }
  })

  it("matches reference results identically across avrupa-players a+an combined shard", () => {
    const queries = ["an", "and", "antonio", "angel", "anthony", "an ma", "ma an", "ando", "anelka"]
    for (const query of queries) {
      for (const limit of [Infinity, 8, 5]) {
        const actual = searchPlayers(avrupaAPlusAn, query, limit)
        const expected = referenceSearchPlayers(avrupaAPlusAn, query, limit)
        expect(actual.length, `a+an count for "${query}" limit=${limit}`).toBe(expected.length)
        expect(actual, `a+an options for "${query}" limit=${limit}`).toEqual(expected)
      }
    }
  })

  it("preserves exact results and unique-ID fast path after excludePlayersById filtering", () => {
    const firstTen = new Set(searchPlayers(superligIndex, "an", 10).map((p) => p.id))
    const filtered = excludePlayersById(superligIndex, firstTen)

    for (const query of ["an", "arda", "ahmet yilmaz"]) {
      const actual = searchPlayers(filtered, query, Infinity)
      const expected = referenceSearchPlayers(filtered, query, Infinity)
      expect(actual.length).toBe(expected.length)
      expect(actual).toEqual(expected)
      for (const item of actual) {
        expect(firstTen.has(item.id)).toBe(false)
      }
    }

    // Empty exclude set returns the same pool reference.
    expect(excludePlayersById(superligIndex, new Set())).toBe(superligIndex)
  })

  it("keeps the best match per player when individually unique shards overlap", () => {
    const prefix = buildPlayerIndex([[1, "Ali Arda"], [2, "Ali Baran"]])
    const infix = buildPlayerIndex([[1, "Ali Arda"], [3, "Ali Cem"]])
    const combined = combinePlayerShards(prefix, infix)
    expect(searchPlayers(combined, "ali", 2).map((player) => player.id)).toEqual([1, 2])
    expect(searchPlayers(combined, "ali", Infinity).map((player) => player.id)).toEqual([1, 2, 3])
    expect(searchPlayers(excludePlayersById(combined, new Set([2])), "ali", 2).map((p) => p.id)).toEqual([1, 3])

    const aliases = combinePlayerShards(prefix, buildPlayerIndex([[1, "Ali", "alias"]]))
    expect(searchPlayers(aliases, "ali", Infinity).map((p) => p.name)).toEqual(["Ali", "Ali Baran"])
  })

  it("falls back to deduplication for alias-bearing team pools and externally constructed fixtures", () => {
    const teamQueries = ["istanbul", "başakşehir", "bb", "galatasaray", "fener", "beşiktaş", "sp", "an"]
    for (const query of teamQueries) {
      for (const limit of [Infinity, 8, 3]) {
        expect(searchPlayers(teamsIdx, query, limit)).toEqual(referenceSearchPlayers(teamsIdx, query, limit))
      }
    }

    const avrupaTeamQueries = ["inter", "real", "bayern", "apoel", "manchester", "sp", "an", "fc"]
    for (const query of avrupaTeamQueries) {
      for (const limit of [Infinity, 8, 3]) {
        expect(searchPlayers(avrupaTeamsIdx, query, limit)).toEqual(
          referenceSearchPlayers(avrupaTeamsIdx, query, limit)
        )
      }
    }

    // Synthetic presorted pool with duplicate IDs (no alias column) must not skip deduplication.
    const dupRows: PlayerIndexRow[] = [
      [10, "Alpha", ""],
      [10, "Alpha Two", "old"],
      [20, "Alpha Beta", ""],
    ]
    const dupPool = buildPlayerIndex(dupRows, { presorted: true })
    expect(searchPlayers(dupPool, "alpha", Infinity)).toEqual(referenceSearchPlayers(dupPool, "alpha", Infinity))
    expect(searchPlayers(dupPool, "alpha", Infinity).map((p) => p.id)).toEqual([10, 20])

    // Externally constructed pool with order set and duplicate IDs (not in uniqueIdPools).
    const externalPool: IndexedPlayer[] = [
      { id: 1, name: "Anil", hint: "", duplicate: false, key: "ANIL", words: ["ANIL"], order: 0 },
      { id: 1, name: "Anil Alias", hint: "old", duplicate: false, key: "ANILALIAS", words: ["ANIL", "ALIAS"], order: 1 },
      { id: 2, name: "Can", hint: "", duplicate: false, key: "CAN", words: ["CAN"], order: 2 },
    ]
    expect(searchPlayers(externalPool, "an", Infinity)).toEqual(referenceSearchPlayers(externalPool, "an", Infinity))
    expect(searchPlayers(externalPool, "an", Infinity).map((p) => p.id)).toEqual([1, 2])
  })

  it("runs avrupa a+an 'an' (Infinity) under 1.5 ms", () => {
    // Warm up JIT
    for (let i = 0; i < 15; i += 1) {
      searchPlayers(avrupaAPlusAn, "an", Infinity)
    }

    const runs = 25
    const times: number[] = []
    let matchCount = 0
    for (let i = 0; i < runs; i += 1) {
      const t0 = performance.now()
      const res = searchPlayers(avrupaAPlusAn, "an", Infinity)
      times.push(performance.now() - t0)
      matchCount = res.length
    }

    times.sort((a, b) => a - b)
    const medianMs = times[Math.floor(times.length / 2)]
    expect(matchCount).toBeGreaterThan(5000)
    expect(medianMs).toBeLessThan(1.5)
  })
})
