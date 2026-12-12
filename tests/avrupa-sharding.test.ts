import { performance } from "node:perf_hooks"
import { describe, expect, it } from "vitest"
import { buildPlayerIndex, combinePlayerShards, playerShardKey, searchPlayers } from "@/lib/games/client"
import { duelloShared, duelloSharedRosters } from "@/lib/games/duello"
import { avrupaDuello, avrupaDuelloShards, avrupaInfixShards, avrupaPlayerShards, avrupaPlayers, loadEurope, withSuperligAppearances } from "@/pipeline/games/avrupa"
import { searchKey } from "@/lib/games/normalize"
import { loadDataset } from "@/pipeline/games/dataset"

describe("avrupa sharded player index and per-club shards", () => {
  const dataset = loadDataset(0)
  const europe = withSuperligAppearances(loadEurope(), dataset)
  const superligPlayers = new Map([...dataset.players].map(([id, player]) => [id, player.name]))
  const allRows = avrupaPlayers(europe, superligPlayers)
  const playerShards = avrupaPlayerShards(allRows)
  const fullIndex = buildPlayerIndex(allRows)
  const shardedIndexes = Object.fromEntries(
    Object.entries(playerShards).map(([letter, rows]) => [letter, buildPlayerIndex(rows, { presorted: true })])
  )

  it("fills Turkish league appearances without counting a season twice or changing the 1992/93 rule", () => {
    const data = avrupaDuello(europe)
    expect(duelloShared(data, 141, 36)).toContain(90976) // Tanju Çolak, including his earlier Galatasaray spell
    expect(new Map(data.clubs[114]).get(6904)).toBeGreaterThanOrEqual(229) // Sergen Yalçın
    expect(allRows.some(([id]) => id === 114619)).toBe(false) // Şenol Güneş retired before this mode's window
    const countsBySeason = (data: typeof europe) => {
      const rows = data.stints.filter(([, year, club]) => year !== null && dataset.clubs.has(club))
      const counts = new Map(rows.map(([id, year, club, apps]) => [`${id}:${year}:${club}`, apps]))
      expect(counts.size).toBe(rows.length)
      return counts
    }
    const counts = countsBySeason(loadEurope())
    const combined = countsBySeason(europe)
    for (const { player, season, club, apps } of dataset.stints) {
      if (!europe.clubs[club]) continue
      const slot = `${player}:${season}:${club}`
      expect(combined.get(slot), slot).toBe(Math.max(counts.get(slot) ?? 0, apps))
    }
  })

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

  })

  it("keeps substring, multi-word and sparse results identical to the full player pool", () => {
    const infix = avrupaInfixShards(allRows)
    for (const rows of Object.values(infix)) {
      expect(Buffer.byteLength(JSON.stringify(rows))).toBeLessThan(250 * 1024)
    }
    const queries = [
      "onal", "essi", "ükü", "h şü", "zid", "o nal", "naldo", "mess", "içar",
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

    for (const query of queries) {
      const prefix = shardedIndexes[playerShardKey(query)!]
      const pair = searchKey(query).slice(0, 2).toLowerCase()
      const pool = combinePlayerShards(prefix, buildPlayerIndex(infix[pair], { presorted: true }))
      expect(searchPlayers(pool, query, 8), query).toEqual(searchPlayers(fullIndex, query, 8))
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

    // Compare medians so that a single garbage collection or scheduler pause
    // in the parallel test suite cannot dominate either measurement.
    const sampleLetters = ["a", "h", "m", "r", "s"]
    const fullTimes: number[] = []
    const shardTimes: number[] = []
    for (let i = 0; i < 7; i++) {
      const t0 = performance.now()
      buildPlayerIndex(allRows)
      const t1 = performance.now()
      fullTimes.push(t1 - t0)
      for (const letter of sampleLetters) buildPlayerIndex(playerShards[letter], { presorted: true })
      shardTimes.push((performance.now() - t1) / sampleLetters.length)
    }
    const median = (times: number[]) => times.sort((a, b) => a - b)[Math.floor(times.length / 2)]
    expect(median(shardTimes)).toBeLessThan(median(fullTimes) * 0.2)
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
