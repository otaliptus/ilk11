import { describe, expect, it } from "vitest"
import { buildRankedPlayerIndex, combinePlayerShards, excludePlayersById, searchPlayers } from "@/lib/games/client"
import { searchKey } from "@/lib/games/normalize"
import type { PlayerIndexRow } from "@/lib/games/types"
import { avrupaInfixShards, avrupaPlayerShards, avrupaPlayers, loadEurope, withSuperligAppearances } from "@/pipeline/games/avrupa"
import { loadDataset, playerIndex, withCup } from "@/pipeline/games/dataset"
import { playerRanking, rankPlayerShard } from "@/pipeline/games/player-ranking"

describe("career-ranked player pickers", () => {
  const league = loadDataset(0)
  const rosters = withCup(league)
  const europe = withSuperligAppearances(loadEurope(), rosters)
  const ranking = playerRanking(rosters, europe)

  it("uses the highest fee, then known appearances without double counting, then Turkish name and ID", () => {
    const data = {
      players: new Map(), byPlayer: new Map(), clubs: new Map([[1, { name: "One" }]]),
      stints: [
        { player: 4, club: 1, season: 2011, apps: 9 },
        { player: 5, club: 2, season: 2020, apps: 14 },
      ],
    }
    const combined = withSuperligAppearances({
      clubs: { 1: { name: "One", tm: "One", aliases: [] } }, players: {},
      stints: [[4, 2011, 1, 12], [4, 2012, 1, 1], [6, 2012, 1, null]],
    }, data)
    const { compareRows } = playerRanking(data, combined, { 1: 300, 2: 100, 3: 0 })
    const rows: PlayerIndexRow[] = [[3, "İlker"], [4, "Ali"], [6, "Ilgaz"], [5, "Zafer"], [2, "Efe"], [1, "Yaşar"], [7, "İlker"]]
    expect(rows.sort(compareRows).map(([id]) => id)).toEqual([1, 2, 5, 4, 6, 3, 7])
  })

  it("keeps all matches, hints for non-adjacent namesakes, and full-name priority after exclusions", () => {
    const rows: PlayerIndexRow[] = [
      [1, "Zeki Arda", "2005/06"], [2, "Arda Turan"], [3, "Kardak"], [4, "Zeki Arda", "2016/17"], [5, "Arda"],
    ]
    const pool = buildRankedPlayerIndex(rows)
    expect(searchPlayers(pool, "arda", 3).map((p) => p.id)).toEqual([5, 1, 2])
    expect(searchPlayers(pool, "ard", Infinity).map((p) => p.id)).toEqual([1, 2, 4, 5, 3])
    expect(searchPlayers(pool, "ard ze").map((p) => p.id)).toEqual([1, 4])
    const filtered = excludePlayersById(pool, new Set([1]))
    expect(searchPlayers(filtered, "arda", Infinity).map((p) => p.id)).toEqual([5, 2, 4, 3])
    expect(searchPlayers(filtered, "zeki arda")[0]).toMatchObject({ id: 4, duplicate: true, hint: "2016/17" })
  })

  it("puts the same expensive transfers first in league and Cup games, including moves outside Turkey", () => {
    for (const data of [league, rosters]) {
      const pool = buildRankedPlayerIndex(playerIndex(data).sort(ranking.compareRows))
      expect(searchPlayers(pool, "ard", 2).map((p) => p.name)).toEqual(["Arda Turan", "Arda Güler"])
      expect(searchPlayers(pool, "gokhan suzen", 1)[0].id).toBe(54175)
      const all = searchPlayers(pool, "gok", Infinity)
      expect(all[0].name).toBe("Gökhan Inler")
      expect(all.slice(0, 8).some((p) => p.id === 54175)).toBe(true)
      expect(new Set(all.map((p) => p.id)).size).toBe(all.length)
      expect(searchPlayers(pool, "gök", 8)).toEqual(all.slice(0, 8))
    }
  })

  it("interleaves prefix and infix shards in full-pool order before applying limits", () => {
    const names = new Map([...rosters.players].map(([id, p]) => [id, p.name]))
    const full = avrupaPlayers(europe, names).sort(ranking.compareRows)
    const order = new Map(full.map(([id], index) => [id, index]))
    const pool = buildRankedPlayerIndex(full)
    const prefix = avrupaPlayerShards(full)
    const infix = avrupaInfixShards(full)
    const shard = (rows: PlayerIndexRow[]) => buildRankedPlayerIndex(rankPlayerShard([...rows].reverse(), order))
    for (const q of ["an", "al", "gök", "ron", "onal", "ess", "şükür", "yıl", "a r", "de jong", "Cristiano Ronaldo"]) {
      const key = searchKey(q).toLowerCase()
      const joined = combinePlayerShards(shard(prefix[key[0]]), shard(infix[key.slice(0, 2)]))
      const results = searchPlayers(joined, q, Infinity)
      expect(results, q).toEqual(searchPlayers(pool, q, Infinity))
      expect(searchPlayers(joined, q, 8), q).toEqual(results.slice(0, 8))
    }
  })
})
