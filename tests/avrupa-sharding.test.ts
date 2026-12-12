import { performance } from "node:perf_hooks"
import { describe, expect, it } from "vitest"
import { buildPlayerIndex, playerShardKey, searchPlayers } from "@/lib/games/client"
import { duelloShared, duelloSharedRosters } from "@/lib/games/duello"
import { avrupaDuello, avrupaDuelloShards, avrupaPlayerShards, avrupaPlayers, loadEurope } from "@/pipeline/games/avrupa"
import { loadDataset } from "@/pipeline/games/dataset"

describe("avrupa sharded player index and per-club shards", () => {
  const europe = loadEurope()
  const dataset = loadDataset()
  const superligPlayers = new Map([...dataset.players].map(([id, player]) => [id, player.name]))
  const allRows = avrupaPlayers(europe, superligPlayers)
  const playerShards = avrupaPlayerShards(allRows)
  const fullIndex = buildPlayerIndex(allRows)
  const shardedIndexes = Object.fromEntries(
    Object.entries(playerShards).map(([letter, rows]) => [letter, buildPlayerIndex(rows, { presorted: true })])
  )

  it("keeps every Avrupa player shard under 250 kB and omits trailing empty hints", () => {
    const letters = Object.keys(playerShards).sort()
    expect(letters).toHaveLength(26)
    for (const letter of letters) {
      const rows = playerShards[letter]
      const bytes = Buffer.byteLength(JSON.stringify(rows), "utf8")
      expect(bytes).toBeLessThan(250 * 1024)
      for (const row of rows) {
        if (row.length === 2) {
          expect(row[2]).toBeUndefined()
        } else {
          expect(row[2]).toBeTruthy()
        }
      }
    }
  })

  it("matches full-dataset top-8 suggestions and hints across representative 2+ char queries", () => {
    const exactTop8Queries = [
      "ronaldo",
      "cristiano",
      "cristiano ronaldo",
      "lionel",
      "lionel messi",
      "zidane",
      "hakan",
      "hakan şükür",
      "mauro icardi",
      "danilo",
      "de jong",
      "jong",
      "frenkie",
      "drogba",
      "pepe",
      "arda",
      "ha",
      "ma",
      "ro",
      "zi",
      "su",
      "al",
      "de",
      "ka",
      "mu",
      "se",
      "va",
    ]

    for (const query of exactTop8Queries) {
      const key = playerShardKey(query)
      expect(key).not.toBeNull()
      const shardResult = searchPlayers(shardedIndexes[key!], query, 8)
      const fullResult = searchPlayers(fullIndex, query, 8)
      expect(shardResult, `query "${query}"`).toEqual(fullResult)
    }

    // Sparse surname queries match every word-prefix hit from the full dataset in exact order with identical hints.
    const sparseSurnameQueries = [
      "messi",
      "sukur",
      "şükür",
      "icardi",
      "sneijder",
      "quaresma",
      "etoo",
      "eto'o",
      "ibrahimovic",
      "ibrahimović",
      "özil",
      "ozil",
      "çakır",
      "cakir",
      "ilhan",
      "İLHAN",
      "güler",
      "meireles",
      "overmars",
    ]

    for (const query of sparseSurnameQueries) {
      const key = playerShardKey(query)
      expect(key).not.toBeNull()
      const shardResult = searchPlayers(shardedIndexes[key!], query, 8)
      const fullWordPrefix = searchPlayers(
        fullIndex.filter((p) => p.words.some((w) => w.startsWith(key!.toUpperCase()))),
        query,
        8
      )
      expect(shardResult, `sparse query "${query}"`).toEqual(fullWordPrefix)
      expect(shardResult.length, `sparse query "${query}" non-empty`).toBeGreaterThan(0)
    }
  })

  it("preserves exact duplicate flags and Turkish collation order when presorted", () => {
    const presortedFull = buildPlayerIndex(allRows, { presorted: true })
    expect(presortedFull).toHaveLength(fullIndex.length)
    for (let i = 0; i < fullIndex.length; i += 1) {
      expect(presortedFull[i].id).toBe(fullIndex[i].id)
      expect(presortedFull[i].name).toBe(fullIndex[i].name)
      expect(presortedFull[i].hint).toBe(fullIndex[i].hint)
      expect(presortedFull[i].duplicate).toBe(fullIndex[i].duplicate)
      expect(presortedFull[i].order).toBe(i)
    }
  })

  it("cuts index initialization time by >80% when building a presorted shard vs full sorted index", () => {
    // Warm up JIT
    buildPlayerIndex(allRows)
    buildPlayerIndex(playerShards.m, { presorted: true })

    const t0 = performance.now()
    buildPlayerIndex(allRows)
    const fullMs = performance.now() - t0

    // Measure average across representative shards (a, h, m, r, s)
    const sampleLetters = ["a", "h", "m", "r", "s"]
    const t1 = performance.now()
    for (const letter of sampleLetters) buildPlayerIndex(playerShards[letter], { presorted: true })
    const avgShardMs = (performance.now() - t1) / sampleLetters.length

    expect(avgShardMs).toBeLessThan(fullMs * 0.2)
  })

  it("emits 100 per-club Avrupa shards under 250 kB with identical shared-player ordering and resolved names", () => {
    const monolithic = avrupaDuello(europe)
    const shards = avrupaDuelloShards(europe, superligPlayers)
    const clubIds = Object.keys(europe.clubs)
    expect(Object.keys(shards)).toHaveLength(100)

    for (const id of clubIds) {
      const bytes = Buffer.byteLength(JSON.stringify(shards[id]), "utf8")
      expect(bytes).toBeLessThan(250 * 1024)
      expect(shards[id].length).toBe(monolithic.clubs[id].length)
    }

    const clubByName = (name: string) => Number(Object.entries(europe.clubs).find(([, c]) => c.name === name)![0])
    const pairs: [string, string][] = [
      ["Real Madrid", "Juventus"],
      ["Barcelona", "Inter"],
      ["Galatasaray", "Inter"],
      ["Beşiktaş", "Porto"],
    ]
    for (const [aName, bName] of pairs) {
      const a = clubByName(aName)
      const b = clubByName(bName)
      const expectedIds = duelloShared(monolithic, a, b)
      const { answers, names } = duelloSharedRosters(shards[a], shards[b])
      expect(answers).toEqual(expectedIds)
      for (const id of answers) {
        expect(names[id]).toBe(superligPlayers.get(id) ?? europe.players[id]?.name ?? String(id))
      }
    }
  })
})
