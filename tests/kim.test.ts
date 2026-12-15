import { afterEach, describe, expect, it, vi } from "vitest"
import { loadKimPlayersForIds, resetKimPlayerCache } from "@/components/games/kim-game"
import {
  KIM_DATA_FROM,
  KIM_GROUPS,
  KIM_LAST_SEASON,
  KIM_PLAYER_SHARDS,
  type KimPlayers,
  kimFinished,
  kimGroup,
  kimGuess,
  kimInitialState,
  kimLine,
  kimMarks,
  kimPlayerShard,
  kimRow,
  kimScore,
  kimSeasonLabel,
  kimShareText,
} from "@/lib/games/kim"
import { formatScore } from "@/lib/games/meta"
import type { KimPuzzle } from "@/lib/games/types"
import { loadDataset, withCup } from "@/pipeline/games/dataset"
import { KIM_BIG, KIM_REPEAT_DAYS, kimCheck, kimContext, kimPlayerShards, kimPlayers, kimPuzzle } from "@/pipeline/games/kim"
import { addDays, readSchedule } from "@/pipeline/games/schedule-file"

const puzzle: KimPuzzle = {
  player: 1,
  name: "Gizli",
  first: 2006,
  last: 2020,
  goals: 187,
  apps: 412,
  nat: "Türkiye",
  group: 3,
  clubs: [
    { id: 449, name: "Trabzonspor" },
    { id: 141, name: "Galatasaray" },
  ],
}

const players: KimPlayers = {
  nats: [
    ["Türkiye", "🇹🇷"],
    ["Brezilya", "🇧🇷"],
  ],
  players: {
    1: [2006, 187, 412, 0, 3, 2020, 449, 141],
    2: [2000, 40, 300, 1, 2, 2010, 36, 141, 449],
    3: [2006, 200, 100, 0, 3, 2022, 114],
    4: [1985, 0, 60, 1, 0, 2020, 6, 20],
    5: [2026, 0, 0, 0, 1, 2026],
  },
}

describe("kim logic", () => {
  it("maps positions to four groups", () => {
    const groups = {
      Kaleci: ["Goalkeeper"],
      Defans: ["Centre-Back", "Sweeper", "Defender", "Left-Back", "Right-Back"],
      "Orta saha": ["Defensive Midfield", "Central Midfield", "Left Midfield", "Midfield", "Attacking Midfield"],
      Forvet: ["Left Winger", "Right Winger", "Second Striker", "Centre-Forward", "Attack"],
    }
    for (const [label, positions] of Object.entries(groups)) {
      for (const position of positions) expect(KIM_GROUPS[kimGroup(position)], position).toBe(label)
    }
  })

  it("compares a guess with the answer", () => {
    expect(kimRow(players, 2)).toEqual({
      first: 2000,
      last: 2010,
      goals: 40,
      apps: 300,
      nat: "Brezilya",
      flag: "🇧🇷",
      group: 2,
      clubs: [36, 141, 449],
    })
    const mark = kimMarks(puzzle, 2, kimRow(players, 2)!)
    expect(mark).toEqual({
      correct: false,
      nat: false,
      group: false,
      clubs: [
        { id: 449, name: "Trabzonspor" },
        { id: 141, name: "Galatasaray" },
      ],
      first: "up",
      last: "up",
      teams: "down",
      goals: "up",
      apps: "up",
    })
    const other = kimMarks(puzzle, 3, kimRow(players, 3)!)
    expect([other.nat, other.group, other.clubs, other.first, other.last, other.teams, other.goals, other.apps]).toEqual([
      true,
      true,
      [],
      "equal",
      "down",
      "up",
      "down",
      "up",
    ])
    const early = kimMarks(puzzle, 4, kimRow(players, 4)!)
    expect([early.first, early.last, early.teams]).toEqual(["up", "equal", "equal"])
    const recent = kimMarks(puzzle, 5, kimRow(players, 5)!)
    expect([recent.first, recent.last, recent.teams, recent.clubs]).toEqual(["down", "down", "up", []])
    const answer = kimMarks(puzzle, 1, kimRow(players, 1)!)
    expect([answer.correct, answer.first, answer.last, answer.teams, answer.goals, answer.apps]).toEqual([
      true,
      "equal",
      "equal",
      "equal",
      "equal",
      "equal",
    ])
    expect(kimRow(players, 9)).toBeNull()
    expect(kimSeasonLabel(2000)).toBe("2000/01")
    expect(kimSeasonLabel(1985)).toBe("≤1985/86")
    expect(kimSeasonLabel(1985, "last")).toBe("1985/86")
    expect(kimSeasonLabel(2009)).toBe("2009/10")
    expect(kimLine({ ...puzzle, last: 2026 })).toContain("2006/07–2026/27")
    expect(kimLine(puzzle)).toBe("Trabzonspor, Galatasaray · 2006–2021 · 412 maç · 187 gol")
  })

  it("takes eight guesses, scores 9 minus guesses used and shares one row per guess", () => {
    let state = kimInitialState()
    state = kimGuess(puzzle, state, { player: 2, name: "B" }).state
    expect(kimGuess(puzzle, state, { player: 2, name: "B" }).result).toBe("duplicate")
    state = kimGuess(puzzle, state, { player: 3, name: "C" }).state
    const last = kimGuess(puzzle, state, { player: 1, name: "Gizli" })
    expect(last.result).toBe("correct")
    state = last.state
    expect(kimFinished(puzzle, state)).toBe(true)
    expect(kimGuess(puzzle, state, { player: 4, name: "D" }).result).toBe("over")
    expect(kimScore(puzzle, state)).toBe(6)
    expect(formatScore("kim", 6)).toBe("3/8")
    const marks = state.guesses.map((guess) => kimMarks(puzzle, guess.player, kimRow(players, guess.player)!))
    expect(kimShareText(marks, 4, "u")).toBe("Kim #4\n3/8\n⬜⬜🟨⬆️⬆️⬇️⬆️⬆️\n🟩🟩⬜🟩⬇️⬆️⬇️⬆️\n🟩🟩🟩🟩🟩🟩🟩🟩\nu")

    let lost = kimInitialState()
    for (let player = 10; player < 18; player += 1) lost = kimGuess(puzzle, lost, { player, name: "x" }).state
    expect(kimFinished(puzzle, lost)).toBe(true)
    expect(kimScore(puzzle, lost)).toBe(0)
    expect(kimShareText([], 5, "u")).toBe("Kim #5\nX/8\nu")
  })
})

describe("kim schedule", () => {
  const data = loadDataset()
  const everyone = loadDataset(0)
  const rosters = withCup(everyone)
  const context = kimContext(data, everyone, rosters)
  const file = kimPlayers(context)
  const schedule = readSchedule<KimPuzzle>("kim")!
  const days = Object.entries(schedule.days).map(([key, entry]) => [key, kimPuzzle(context, entry.player)] as const).sort(([a], [b]) => a.localeCompare(b))

  it("runs every day from 2026-12-08 to at least 2027-12-31", () => {
    expect(schedule.start).toBe("2026-12-08")
    days.forEach(([key], index) => expect(key).toBe(addDays(schedule.start, index)))
    expect(days.at(-1)![0] >= "2027-12-31").toBe(true)
  })

  it("passes the build check", () => {
    for (const [dateKey, entry] of days) expect(kimCheck(context, dateKey, entry, schedule.days, true), dateKey).toEqual([])
  })

  it("counts a Cup club while keeping league seasons and totals intact", () => {
    const row = kimRow(file, 700034)! // Uğur Kaan Yıldız
    const league = everyone.byPlayer.get(700034)!
    expect(row.clubs).toContain(36)
    expect(row.first).toBe(2025)
    expect(row.apps).toBe(league.reduce((sum, stint) => sum + stint.apps, 0))
    expect(row.goals).toBe(league.reduce((sum, stint) => sum + stint.goals, 0))
  })

  it("gives a debutant his first club, season and match instead of an empty career", () => {
    expect(kimRow(file, 1583414)).toMatchObject({ first: 2026, last: 2026, clubs: [12382] })
    expect(kimRow(file, 1583414)!.apps).toBeGreaterThanOrEqual(1)
  })

  it("picks well-known players who started in 2001/02 or later, with totals up to 2026/27", () => {
    for (const [dateKey, entry] of days) {
      const all = everyone.byPlayer.get(entry.player)!
      expect(Math.min(...all.map((stint) => stint.season)), dateKey).toBeGreaterThanOrEqual(2001)
      const done = all.filter((stint) => stint.season <= KIM_LAST_SEASON)
      const apps = done.reduce((sum, stint) => sum + stint.apps, 0)
      const goals = done.reduce((sum, stint) => sum + stint.goals, 0)
      const big = KIM_BIG.map((club) => {
        const at = done.filter((stint) => stint.club === club)
        return [at.reduce((sum, stint) => sum + stint.apps, 0), at.reduce((sum, stint) => sum + stint.goals, 0)]
      })
      const known = big.some(([clubApps, clubGoals]) => clubApps >= 80 || (clubApps >= 45 && clubGoals >= 15))
      expect(apps >= 250 || goals >= 60 || known, `${dateKey} ${entry.name}`).toBe(true)
      expect([entry.apps, entry.goals], dateKey).toEqual([apps, goals])
      expect(entry.clubs.map((club) => club.id).sort(), dateKey).toEqual([...new Set(rosters.byPlayer.get(entry.player)!.map((stint) => stint.club))].sort())
    }
  })

  it("repeats an answer only after 180 days", () => {
    expect(KIM_REPEAT_DAYS).toBe(180)
    const last = new Map<number, string>()
    for (const [dateKey, entry] of days) {
      const before = last.get(entry.player)
      if (before) expect(before < addDays(dateKey, -KIM_REPEAT_DAYS), `${dateKey} ${entry.name}`).toBe(true)
      last.set(entry.player, dateKey)
    }
  })

  it("mixes positions and eras", () => {
    for (let index = 0; index + 30 <= days.length; index += 1) {
      const window = days.slice(index, index + 30).map(([, entry]) => entry)
      const groups = new Set(window.map((entry) => entry.group))
      const eras = new Set(window.map((entry) => Math.min(2020, entry.first - (entry.first % 5))))
      expect(groups.size, days[index][0]).toBe(4)
      expect(eras.size, days[index][0]).toBe(5)
      expect(window.filter((entry) => entry.group === 3).length, days[index][0]).toBeLessThanOrEqual(13)
    }
  })

  it("keeps one-club players to 30% of the year", () => {
    expect(days.filter(([, entry]) => entry.clubs.length === 1).length / days.length).toBeLessThanOrEqual(0.3)
  })

  it("ships every search index player with the answer's values", () => {
    expect(Object.keys(file.players).map(Number).sort((a, b) => a - b)).toEqual([...everyone.byPlayer.keys()].sort((a, b) => a - b))
    for (const [dateKey, entry] of days) {
      const row = kimRow(file, entry.player)!
      expect([row.first, row.last, row.goals, row.apps, row.nat, row.group, row.clubs], dateKey).toEqual([
        entry.first,
        entry.last,
        entry.goals,
        entry.apps,
        entry.nat,
        entry.group,
        entry.clubs.map((club) => club.id),
      ])
    }
  })

  it("gives every player the last season and the number of clubs to 2026/27", () => {
    for (const id of Object.keys(file.players)) {
      const row = kimRow(file, Number(id))!
      const all = everyone.byPlayer.get(Number(id))!
      const done = all.filter((stint) => stint.season <= KIM_LAST_SEASON)
      const last = done.length > 0 ? Math.max(...done.map((stint) => stint.season)) : Math.min(...all.map((stint) => stint.season))
      expect([row.last, row.clubs.length], id).toEqual([last, new Set(rosters.byPlayer.get(Number(id))!.map((stint) => stint.club)).size])
      expect(row.last >= row.first && row.last >= KIM_DATA_FROM, id).toBe(true)
      // Old clients read the last season as a club id, so no club id may look like a season.
      for (const club of row.clubs) expect(club >= KIM_DATA_FROM && club <= KIM_LAST_SEASON + 1, `${id} ${club}`).toBe(false)
    }
  })

  it("shards all players into 32 deterministic buckets under 20 kB that round-trip identically", () => {
    expect(KIM_PLAYER_SHARDS).toBe(32)
    expect(kimPlayerShard(0)).toBe(0)
    expect(kimPlayerShard(32)).toBe(0)
    expect(kimPlayerShard(-33)).toBe(1)

    const sharded = kimPlayerShards(file)
    expect(sharded.meta.nats).toEqual(file.nats)
    expect(Buffer.byteLength(JSON.stringify(sharded.meta), "utf8")).toBeLessThan(20_000)

    const bucketKeys = Object.keys(sharded.shards)
      .map(Number)
      .sort((a, b) => a - b)
    expect(bucketKeys).toEqual(Array.from({ length: KIM_PLAYER_SHARDS }, (_, i) => i))

    let totalEntries = 0
    for (const bucket of bucketKeys) {
      const shard = sharded.shards[bucket]
      const bytes = Buffer.byteLength(JSON.stringify(shard), "utf8")
      expect(bytes, `shard ${bucket} size`).toBeLessThan(20_000)
      totalEntries += Object.keys(shard).length
      for (const id of Object.keys(shard)) {
        expect(kimPlayerShard(Number(id)), id).toBe(bucket)
      }
    }
    expect(totalEntries).toBe(Object.keys(file.players).length)

    for (const id of Object.keys(file.players)) {
      const playerId = Number(id)
      const bucket = kimPlayerShard(playerId)
      const fromShard = kimRow({ nats: sharded.meta.nats, players: sharded.shards[bucket] }, playerId)
      expect(fromShard, id).toEqual(kimRow(file, playerId))
    }
  })
})

describe("kim lazy shard loader", () => {
  const originalFetch = globalThis.fetch

  afterEach(() => {
    resetKimPlayerCache()
    globalThis.fetch = originalFetch
  })

  it("loads only meta.json and the unique required shard buckets when restoring saved guesses", async () => {
    resetKimPlayerCache()
    const fetchedUrls: string[] = []
    globalThis.fetch = vi.fn().mockImplementation((input: string | URL) => {
      const url = String(input)
      fetchedUrls.push(url)
      if (url.includes("/kim-players/meta.json")) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ nats: players.nats }),
        })
      }
      const match = url.match(/\/kim-players\/(\d+)\.json/)
      if (match) {
        const bucket = Number(match[1])
        const entries: Record<string, number[]> = {}
        for (const [id, row] of Object.entries(players.players)) {
          if (kimPlayerShard(Number(id)) === bucket) entries[id] = row
        }
        if (bucket === 2) entries[34] = players.players[2]
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve(entries),
        })
      }
      return Promise.resolve({ ok: false, status: 404 })
    }) as unknown as typeof fetch

    // Saved guesses: player 2 (bucket 2), player 34 (bucket 2), player 3 (bucket 3)
    const loaded = await loadKimPlayersForIds([2, 34, 3])
    expect(fetchedUrls.map((u) => u.split("?")[0])).toEqual([
      "/data/games/kim-players/meta.json",
      "/data/games/kim-players/2.json",
      "/data/games/kim-players/3.json",
    ])
    expect(kimRow(loaded, 2)).toEqual(kimRow(players, 2))
    expect(kimRow(loaded, 34)).toEqual(kimRow(players, 2))
    expect(kimRow(loaded, 3)).toEqual(kimRow(players, 3))

    // Subsequent call for already-cached shard performs 0 additional fetches
    const countBefore = fetchedUrls.length
    await loadKimPlayersForIds([2])
    expect(fetchedUrls.length).toBe(countBefore)
  })

  it("deduplicates concurrent fetches for the same shard and retries after a failed fetch", async () => {
    resetKimPlayerCache()
    let failNext = true
    let shardRequests = 0
    globalThis.fetch = vi.fn().mockImplementation((input: string | URL) => {
      const url = String(input)
      if (url.includes("/kim-players/meta.json")) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ nats: players.nats }),
        })
      }
      if (url.includes("/kim-players/1.json")) {
        shardRequests += 1
        if (failNext) {
          return Promise.resolve({ ok: false, status: 503 })
        }
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ 1: players.players[1] }),
        })
      }
      return Promise.resolve({ ok: false, status: 404 })
    }) as unknown as typeof fetch

    // First attempt fails
    await expect(loadKimPlayersForIds([1])).rejects.toThrow("503")
    expect(shardRequests).toBe(1)

    // Retry succeeds and deduplicates concurrent requests
    failNext = false
    const [a, b] = await Promise.all([loadKimPlayersForIds([1]), loadKimPlayersForIds([1])])
    expect(shardRequests).toBe(2)
    expect(kimRow(a, 1)).toEqual(kimRow(players, 1))
    expect(kimRow(b, 1)).toEqual(kimRow(players, 1))
  })
})
