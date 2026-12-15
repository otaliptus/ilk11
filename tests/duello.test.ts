import { afterEach, describe, expect, it, vi } from "vitest"
import {
  DUELLO_CODE,
  DUELLO_GUESS_SECONDS,
  DUELLO_LIST_MAX,
  DUELLO_LIST_TTL_MS,
  DUELLO_PICK_SECONDS,
  type DuelloData,
  type DuelloList,
  type DuelloListing,
  type DuelloRoom,
  type DuelloUlkeData,
  duelloCode,
  duelloGuess,
  duelloList,
  duelloListing,
  duelloMode,
  duelloPick,
  duelloPickRole,
  duelloQuit,
  duelloReady,
  duelloResign,
  duelloRoom,
  duelloSetMode,
  duelloShared,
  duelloSharedNation,
  duelloSit,
  duelloStand,
  duelloTick,
  duelloView,
} from "@/lib/games/duello"

import { nationIndex, type Dataset } from "@/pipeline/games/dataset"

it("keeps country picks stable when a new nationality sorts before them", () => {
  const data: Dataset = {
    clubs: new Map(), seasons: [], stints: [],
    players: new Map([[1, { name: "A", nat: ["The Gambia", "Germany"], pos: "" }]]),
    byPlayer: new Map([[1, []]]),
  }
  const first = nationIndex(data)
  expect(first.nations).toHaveLength(1)
  const [id, label] = first.nations[0]
  expect(label).toBe("Gambiya")
  data.players.set(2, { name: "B", nat: ["Germany"], pos: "" })
  data.byPlayer.set(2, [])
  const next = nationIndex(data)
  expect(next.nations.map(row => row[1])).toEqual(["Almanya", "Gambiya"])
  expect(next.nations[1][0]).toBe(id)
  expect(next.playersByNation[id]).toEqual([1])
})

const A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
const B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"
const C = "cccccccc-cccc-cccc-cccc-cccccccccccc"
const DATA: DuelloData = {
  clubs: {
    1: [[10, 50], [11, 5], [12, 30]],
    2: [[10, 20], [12, 100], [13, 40]],
    3: [[14, 10]],
    4: [[12, 10]],
    5: [[12, 10]],
    6: [[15, 10]],
    7: [[15, 20]],
  },
}
const shared = (a: number, b: number) => duelloShared(DATA, a, b)
const online = new Set([A, B, C])

function started(): DuelloRoom {
  const room = duelloRoom()
  duelloSit(room, A, "Ali", online)
  duelloSit(room, B, "Berk", online)
  duelloReady(room, A, true)
  duelloReady(room, B, true)
  return room
}

function guessing(now = 0): DuelloRoom {
  const room = started()
  duelloPick(room, A, 1, now, shared)
  duelloPick(room, B, 2, now, shared)
  return room
}

describe("düello", () => {
  it("makes room codes in the link format", () => {
    for (let i = 0; i < 50; i++) expect(DUELLO_CODE.test(duelloCode())).toBe(true)
  })

  it("seats two players, keeps a third as a watcher and frees seats of offline players", () => {
    const room = duelloRoom()
    expect(duelloSit(room, A, "  Ali  ", online)).toBe(true)
    expect(duelloSit(room, B, "Berk", online)).toBe(true)
    expect(duelloSit(room, C, "Cem", online)).toBe(false)
    expect(room.seats.map((seat) => seat?.name)).toEqual(["Ali", "Berk"])
    expect(duelloSit(room, C, "Cem", new Set([A, C]))).toBe(true)
    expect(room.seats[1]?.name).toBe("Cem")
    expect(duelloStand(room, A)).toBe(true)
    expect(room.seats[0]).toBeNull()
    expect(duelloSit(room, A, "   ", online)).toBe(false)
  })

  it("starts when both players are ready", () => {
    const room = duelloRoom()
    duelloSit(room, A, "Ali", online)
    duelloSit(room, B, "Berk", online)
    duelloReady(room, A, true)
    expect(room.phase).toBe("lobby")
    duelloReady(room, B, true)
    expect(room.phase).toBe("pick")
    expect(room.round?.number).toBe(1)
    expect(duelloSit(room, C, "Cem", new Set([C]))).toBe(false)
  })

  it("hides a pick until both are in, then opens the round", () => {
    const room = started()
    duelloPick(room, A, 1, 1000, shared)
    expect(room.round?.deadline).toBe(1000 + DUELLO_PICK_SECONDS * 1000)
    expect(duelloView(room, B, online, 0, 0).round?.teams).toEqual([null, null])
    expect(duelloView(room, B, online, 0, 0).round?.picked).toEqual([true, false])
    expect(duelloView(room, A, online, 0, 0).round?.teams).toEqual([1, null])
    expect(duelloView(room, C, online, 1, 0).round?.teams).toEqual([null, null])
    expect(duelloPick(room, A, 2, 1000, shared)).toBe(false)
    duelloPick(room, B, 2, 5000, shared)
    expect(room.phase).toBe("guess")
    expect(room.round?.deadline).toBe(5000 + DUELLO_GUESS_SECONDS * 1000)
    expect(duelloView(room, C, online, 1, 0).round?.teams).toEqual([1, 2])
  })

  it("asks both to pick again on the same club or clubs with no shared player", () => {
    const room = started()
    duelloPick(room, A, 1, 0, shared)
    duelloPick(room, B, 1, 0, shared)
    expect(room.phase).toBe("pick")
    expect(room.notice).toBe("same")
    expect(duelloView(room, C, online, 1, 0).rejected).toEqual([1, 1])
    expect(room.round?.teams).toEqual([null, null])
    expect(room.round?.deadline).toBeNull()
    duelloPick(room, A, 1, 0, shared)
    duelloPick(room, B, 3, 0, shared)
    expect(room.notice).toBe("none")
    expect(duelloView(room, A, online, 0, 0).rejected).toEqual([1, 3])
    expect(room.used).toEqual([[1], [3]])
    expect(duelloPick(room, A, 1, 0, shared)).toBe(false)
    expect(duelloPick(room, B, 3, 0, shared)).toBe(false)
    duelloPick(room, A, 2, 0, shared)
    duelloPick(room, B, 1, 0, shared)
    expect(room.phase).toBe("guess")
    expect(room.used).toEqual([[1, 2], [3, 1]])
    expect(duelloView(room, A, online, 0, 0).rejected).toBeNull()
  })

  it("lets each player pick a club once per match; rejected picks do not count", () => {
    const room = started()
    duelloPick(room, A, 1, 0, shared)
    duelloPick(room, B, 1, 0, shared)
    expect(room.used).toEqual([[], []])
    duelloPick(room, A, 1, 0, shared)
    duelloPick(room, B, 2, 0, shared)
    expect(room.used).toEqual([[1], [2]])
    duelloGuess(room, A, 12, 0)
    expect(duelloPick(room, A, 1, 0, shared)).toBe(false)
    expect(duelloPick(room, B, 1, 0, shared)).toBe(true)
    expect(duelloView(room, A, online, 0, 0).used).toEqual([[1], [2]])
  })

  it("starts each match with every club available again", () => {
    const room = started()
    room.used = [[1], [2]]
    room.phase = "done"
    duelloReady(room, A, true)
    duelloReady(room, B, true)
    expect(room.used).toEqual([[], []])
  })

  it("gives the round to the only player who picked in time", () => {
    const room = started()
    duelloPick(room, B, 2, 0, shared)
    expect(duelloTick(room, DUELLO_PICK_SECONDS * 1000 - 1)).toBe(false)
    expect(duelloTick(room, DUELLO_PICK_SECONDS * 1000)).toBe(true)
    expect(room.score).toEqual([0, 1])
    expect(room.last?.reason).toBe("pick")
    expect(room.round?.number).toBe(2)
  })

  it("lists shared players with the most appearances first", () => {
    expect(shared(1, 2)).toEqual([12, 10])
    expect(shared(1, 3)).toEqual([])
  })

  it("lets each player guess once and shows a wrong guess", () => {
    const room = guessing()
    expect(duelloGuess(room, A, 13, 1000)).toBe(true)
    expect(duelloGuess(room, A, 12, 1000)).toBe(false)
    expect(duelloView(room, B, online, 0, 1000).round?.guesses[0]).toEqual({ player: 13, ok: false })
    expect(duelloGuess(room, C, 12, 1000)).toBe(false)
    expect(duelloGuess(room, B, 10, 2000)).toBe(true)
    expect(room.score).toEqual([0, 1])
    expect(room.last).toMatchObject({ winner: 1, answers: [12, 10], teams: [1, 2] })
    expect(room.phase).toBe("pick")
    expect(room.round?.number).toBe(2)
  })

  it("lets each player write a footballer once per match", () => {
    const room = started()
    duelloPick(room, A, 1, 0, shared)
    duelloPick(room, B, 2, 0, shared)
    expect(duelloGuess(room, A, 13, 0)).toBe(true)
    expect(duelloGuess(room, B, 11, 0)).toBe(true)
    expect(room.round?.number).toBe(2)
    duelloPick(room, A, 2, 0, shared)
    duelloPick(room, B, 1, 0, shared)
    // 13 is A's again, so it is refused and A keeps the guess; B may still write 13.
    expect(duelloGuess(room, A, 13, 0)).toBe(false)
    expect(room.round?.guesses[0]).toBeNull()
    expect(duelloView(room, A, online, 0, 0).guessed).toEqual([[13], [11]])
    expect(duelloGuess(room, B, 13, 0)).toBe(true)
    expect(duelloGuess(room, A, 10, 0)).toBe(true)
    expect(room.score).toEqual([1, 0])
    duelloReady(room, A, true)
    expect(duelloView(room, A, online, 0, 0).guessed).toEqual([[13, 10], [11, 13]])
  })

  it("skips the round when both miss or time runs out", () => {
    const both = guessing()
    duelloGuess(both, A, 13, 0)
    duelloGuess(both, B, 11, 0)
    expect(both.score).toEqual([0, 0])
    expect(both.last?.winner).toBeNull()
    expect(both.round?.number).toBe(2)

    const late = guessing()
    const end = DUELLO_GUESS_SECONDS * 1000
    expect(duelloGuess(late, A, 12, end)).toBe(false)
    expect(duelloTick(late, end)).toBe(true)
    expect(late.score).toEqual([0, 0])
    expect(late.phase).toBe("pick")
  })

  it("ends at three wins and restarts when both are ready again", () => {
    const room = started()
    for (const [a, b, player] of [[1, 2, 10], [4, 5, 12], [6, 7, 15]]) {
      duelloPick(room, A, a, 0, shared)
      duelloPick(room, B, b, 0, shared)
      duelloGuess(room, A, player, 0)
    }
    expect(room.phase).toBe("done")
    expect(room.score).toEqual([3, 0])
    expect(room.round).toBeNull()
    duelloReady(room, A, true)
    expect(room.phase).toBe("done")
    duelloReady(room, B, true)
    expect(room.phase).toBe("pick")
    expect(room.score).toEqual([0, 0])
  })

  it("ends the match for the other player when one resigns", () => {
    const room = guessing()
    duelloGuess(room, A, 12, 0)
    expect(duelloResign(room, C)).toBe(false)
    expect(duelloResign(room, A)).toBe(true)
    expect(room.phase).toBe("done")
    expect(duelloView(room, C, online, 1, 0).result).toEqual({ winner: 1, resigned: true })
    expect(duelloResign(room, B)).toBe(false)
    duelloReady(room, A, true)
    duelloReady(room, B, true)
    expect(room.phase).toBe("pick")
    expect(duelloView(room, A, online, 0, 0).result).toBeNull()
  })

  it("goes back to the lobby when a player quits", () => {
    const room = guessing()
    expect(duelloQuit(room, B)).toBe(true)
    expect(room.phase).toBe("lobby")
    expect(room.seats[1]).toBeNull()
    expect(room.seats[0]?.ready).toBe(false)
    expect(duelloSit(room, C, "Cem", online)).toBe(true)
  })
})

describe("düello room list", () => {
  it("lists a room with one player waiting, and matches being played", () => {
    const room = duelloRoom()
    expect(duelloListing(room, "ABCDEF", online, 0, 0)).toBeNull()
    expect(duelloListing(room, "ABCDEF", online, 1, 1)).toBeNull()
    duelloSit(room, A, "Ali", online)
    expect(duelloListing(room, "ABCDEF", online, 1, 0)).toEqual({ code: "ABCDEF", live: false, names: ["Ali", null], score: [0, 0], watchers: 0 })
    duelloSit(room, B, "Berk", online)
    expect(duelloListing(room, "ABCDEF", online, 2, 0)).toBeNull()
    expect(duelloListing(room, "ABCDEF", new Set([A]), 1, 0)?.names).toEqual(["Ali", null])
    duelloReady(room, A, true)
    duelloReady(room, B, true)
    expect(duelloListing(room, "ABCDEF", online, 3, 1)).toEqual({ code: "ABCDEF", live: true, names: ["Ali", "Berk"], score: [0, 0], watchers: 1 })
    room.phase = "done"
    expect(duelloListing(room, "ABCDEF", online, 2, 0)).toBeNull()
  })

  it("drops stale rooms and puts the newest first", () => {
    const base = { names: ["Ali", null] as [string | null, string | null], score: [0, 0] as [number, number], watchers: 0 }
    const list = duelloList(
      [
        { ...base, code: "AAAAAA", live: false, at: 1000 },
        { ...base, code: "BBBBBB", live: false, at: 5000 },
        { ...base, code: "CCCCCC", live: true, at: 3000 },
        { ...base, code: "DDDDDD", live: false, at: 5000 - DUELLO_LIST_TTL_MS },
      ],
      5000
    )
    expect(list.open.map((room) => room.code)).toEqual(["BBBBBB", "AAAAAA"])
    expect(list.live.map((room) => room.code)).toEqual(["CCCCCC"])
  })
})

describe("düello modes", () => {
  it("reads the mode from a link, Süper Lig by default", () => {
    expect(duelloMode("avrupa")).toBe("avrupa")
    expect(duelloMode("ulke")).toBe("ulke")
    expect(duelloMode("superlig")).toBe("superlig")
    expect(duelloMode(null)).toBe("superlig")
    expect(duelloMode("AVRUPA")).toBe("superlig")
    expect(duelloMode("ULKE")).toBe("superlig")
  })

  it("sets the mode once, from the first visitor of a new room", () => {
    const room = duelloRoom()
    expect(duelloView(room, null, online, 0, 0).mode).toBe("superlig")
    expect(duelloSetMode(room, "avrupa")).toBe(true)
    expect(duelloSetMode(room, null)).toBe(false)
    expect(duelloSetMode(room, "superlig")).toBe(false)
    expect(duelloView(room, null, online, 0, 0).mode).toBe("avrupa")
  })

  it("leaves rooms from before modes as Süper Lig once someone sits", () => {
    const room = duelloRoom()
    duelloSit(room, A, "Ali", online)
    expect(duelloSetMode(room, "avrupa")).toBe(false)
    expect(room.mode).toBeUndefined()
    expect(duelloView(room, A, online, 0, 0).mode).toBe("superlig")
  })

  it("keeps the mode through a match, a rematch and a player leaving", () => {
    const room = duelloRoom()
    duelloSetMode(room, "avrupa")
    duelloSit(room, A, "Ali", online)
    duelloSit(room, B, "Berk", online)
    duelloReady(room, A, true)
    duelloReady(room, B, true)
    duelloResign(room, A)
    duelloReady(room, A, true)
    duelloReady(room, B, true)
    duelloQuit(room, B)
    expect(room.mode).toBe("avrupa")
    expect(duelloView(room, A, online, 0, 0).mode).toBe("avrupa")
  })

  it("lists the mode and hides Avrupa and Takım × Ülke rooms from older pages", () => {
    const room = duelloRoom()
    duelloSetMode(room, "avrupa")
    duelloSit(room, A, "Ali", online)
    expect(duelloListing(room, "ABCDEF", online, 1, 0)?.mode).toBe("avrupa")
    const ulkeRoom = duelloRoom()
    duelloSetMode(ulkeRoom, "ulke")
    duelloSit(ulkeRoom, A, "Ali", online)
    expect(duelloListing(ulkeRoom, "ULKE22", online, 1, 0)?.mode).toBe("ulke")
    const base = { names: ["Ali", null] as [string | null, string | null], score: [0, 0] as [number, number], watchers: 0, live: false }
    const rooms = [
      { ...base, code: "AAAAAA", at: 1000 },
      { ...base, code: "BBBBBB", mode: "superlig" as const, at: 2000 },
      { ...base, code: "CCCCCC", mode: "avrupa" as const, at: 3000 },
      { ...base, code: "DDDDDD", mode: "ulke" as const, at: 4000 },
    ]
    expect(duelloList(rooms, 5000).open.map((listing) => listing.code)).toEqual(["DDDDDD", "CCCCCC", "BBBBBB", "AAAAAA"])
    expect(duelloList(rooms, 5000, true, false).open.map((listing) => listing.code)).toEqual(["CCCCCC", "BBBBBB", "AAAAAA"])
    expect(duelloList(rooms, 5000, false).open.map((listing) => listing.code)).toEqual(["BBBBBB", "AAAAAA"])
  })
})

describe("düello Takım × Ülke mode", () => {
  // Deliberately overlap club IDs (1, 2, 3) with nation IDs (1, 2, 3) to test zero ID collision.
  const ULKE_DATA: DuelloUlkeData = {
    clubs: {
      1: [[10, 50], [11, 20], [12, 80]],
      2: [[10, 15], [13, 40], [14, 60]],
      3: [[15, 10]],
      4: [[16, 30]],
    },
    nations: {
      1: [10, 12, 13],
      2: [11, 14, 16],
      3: [99], // nobody in clubs 1..4
      4: [15],
    },
  }
  const sharedUlke = (club: number, nation: number) => duelloSharedNation(ULKE_DATA, club, nation)

  function startedUlke(): DuelloRoom {
    const room = duelloRoom()
    duelloSetMode(room, "ulke")
    duelloSit(room, A, "Ali", online)
    duelloSit(room, B, "Berk", online)
    duelloReady(room, A, true)
    duelloReady(room, B, true)
    return room
  }

  it("alternates team and nation roles every round only in ulke mode", () => {
    expect(duelloPickRole("superlig", 1, 0)).toBe("team")
    expect(duelloPickRole("superlig", 1, 1)).toBe("team")
    expect(duelloPickRole("avrupa", 2, 0)).toBe("team")
    expect(duelloPickRole("avrupa", 2, 1)).toBe("team")

    expect([duelloPickRole("ulke", 1, 0), duelloPickRole("ulke", 1, 1)]).toEqual(["team", "nation"])
    expect([duelloPickRole("ulke", 2, 0), duelloPickRole("ulke", 2, 1)]).toEqual(["nation", "team"])
    expect([duelloPickRole("ulke", 3, 0), duelloPickRole("ulke", 3, 1)]).toEqual(["team", "nation"])
    expect([duelloPickRole("ulke", 4, 0), duelloPickRole("ulke", 4, 1)]).toEqual(["nation", "team"])
  })

  it("matches club × nation players sorted by club appearances descending", () => {
    expect(sharedUlke(1, 1)).toEqual([12, 10])
    expect(sharedUlke(2, 2)).toEqual([14])
    expect(sharedUlke(1, 3)).toEqual([])
    expect(sharedUlke(999, 1)).toEqual([])
  })

  it("alternates roles across rounds 1, 2, 3 without team/nation ID collisions", () => {
    const room = startedUlke()

    // Round 1 (odd): A picks club 1, B picks nation 1 (same numeric ID 1 -> NOT 'same' notice!)
    expect(duelloPick(room, A, 1, 1000, sharedUlke)).toBe(true)
    expect(duelloPick(room, B, 1, 1500, sharedUlke)).toBe(true)
    expect(room.phase).toBe("guess")
    expect(room.notice).toBeNull()
    expect(room.round?.answers).toEqual([12, 10])
    expect(room.used).toEqual([[1], []])
    expect(room.usedNations).toEqual([[], [1]])
    expect(duelloView(room, A, online, 0, 1500).usedNations).toEqual([[], [1]])

    // Wrong guess by A (11 is nation 2, not nation 1), then right guess by B (10)
    expect(duelloGuess(room, A, 11, 2000)).toBe(true)
    expect(room.round?.guesses[0]).toEqual({ player: 11, ok: false })
    expect(duelloGuess(room, B, 10, 2500)).toBe(true)
    expect(room.score).toEqual([0, 1])
    expect(room.phase).toBe("pick")
    expect(room.round?.number).toBe(2)

    // Round 2 (even): roles swap! A picks nation 1 (allowed even though A used CLUB 1!), B picks club 1 (allowed even though B used NATION 1!)
    expect(duelloPick(room, A, 1, 3000, sharedUlke)).toBe(true)
    expect(duelloPick(room, B, 1, 3500, sharedUlke)).toBe(true)
    expect(room.phase).toBe("guess")
    expect(room.round?.answers).toEqual([12, 10])
    expect(room.used).toEqual([[1], [1]])
    expect(room.usedNations).toEqual([[1], [1]])
    expect(duelloGuess(room, A, 12, 4000)).toBe(true)
    expect(room.score).toEqual([1, 1])
    expect(room.round?.number).toBe(3)

    // Round 3 (odd): back to A team, B nation. Both club 1 (for A) and nation 1 (for B) are now blocked.
    expect(duelloPick(room, A, 1, 5000, sharedUlke)).toBe(false)
    expect(duelloPick(room, B, 1, 5000, sharedUlke)).toBe(false)
    expect(duelloPick(room, A, 2, 5000, sharedUlke)).toBe(true)
    expect(duelloPick(room, B, 2, 5000, sharedUlke)).toBe(true)
    expect(room.phase).toBe("guess")
    expect(room.round?.answers).toEqual([14])
    expect(room.used).toEqual([[1, 2], [1]])
    expect(room.usedNations).toEqual([[1], [1, 2]])
  })

  it("swaps roles on every empty pair without a score, even when the IDs collide", () => {
    const room = startedUlke()
    duelloPick(room, A, 3, 0, sharedUlke)
    duelloPick(room, B, 3, 0, sharedUlke)
    expect(duelloView(room, C, online, 1, 0)).toMatchObject({
      phase: "pick", notice: "none", rejected: [3, 3], rejectedRound: 1, score: [0, 0], last: null,
      round: { number: 2, teams: [null, null], deadline: null, picked: [false, false] },
      used: [[3], []], usedNations: [[], [3]],
    })

    // B can pick A's club. A now picks a nation, and the pair is empty again.
    expect(duelloPick(room, B, 3, 1000, sharedUlke)).toBe(true)
    expect(room.round?.deadline).toBe(1000 + DUELLO_PICK_SECONDS * 1000)
    expect(duelloPick(room, A, 2, 2000, sharedUlke)).toBe(true)
    expect(duelloView(room, A, online, 0, 2000)).toMatchObject({
      phase: "pick", notice: "none", rejected: [2, 3], rejectedRound: 2, score: [0, 0], last: null,
      round: { number: 3, teams: [null, null], deadline: null },
      used: [[3], [3]], usedNations: [[2], [3]],
    })
    expect(duelloPick(room, A, 3, 3000, sharedUlke)).toBe(false)
    expect(duelloPick(room, B, 3, 3000, sharedUlke)).toBe(false)

    duelloPick(room, A, 1, 4000, sharedUlke)
    duelloPick(room, B, 2, 4000, sharedUlke)
    expect(room.phase).toBe("guess")
    expect(duelloView(room, A, online, 0, 4000).rejected).toBeNull()
    expect(duelloGuess(room, A, 11, 5000)).toBe(true)
    expect(room.score).toEqual([1, 0])
    expect(room.round?.number).toBe(4)
  })

  it("only skips a matching pair when neither seat can still use any answer", () => {
    const room = startedUlke()
    room.guessed = [[15], [15]]
    duelloPick(room, A, 3, 0, sharedUlke)
    duelloPick(room, B, 4, 0, sharedUlke)
    expect(room.round?.number).toBe(2)
    room.guessed = [[11], []]
    duelloPick(room, A, 2, 0, sharedUlke)
    duelloPick(room, B, 1, 0, sharedUlke)
    expect(room.phase).toBe("guess")
    expect(duelloGuess(room, A, 11, 1000)).toBe(false)
    expect(duelloGuess(room, B, 11, 1100)).toBe(true)
    expect(room.score).toEqual([0, 1])
  })

  it("handles pick/guess timeouts and resets used and usedNations on rematch", () => {
    const room = startedUlke()

    // Round 1 pick timeout: B picks nation 1, A times out -> B wins round 1 and advances to round 2
    expect(duelloPick(room, B, 1, 0, sharedUlke)).toBe(true)
    expect(duelloTick(room, DUELLO_PICK_SECONDS * 1000)).toBe(true)
    expect(room.score).toEqual([0, 1])
    expect(room.last?.reason).toBe("pick")
    expect(room.round?.number).toBe(2)

    // Round 2 (even): A picks nation 1, B picks club 1 -> guess timeout skips round and advances to round 3
    expect(duelloPick(room, A, 1, 1000, sharedUlke)).toBe(true)
    expect(duelloPick(room, B, 1, 1000, sharedUlke)).toBe(true)
    expect(duelloTick(room, 1000 + DUELLO_GUESS_SECONDS * 1000)).toBe(true)
    expect(room.score).toEqual([0, 1])
    expect(room.last?.winner).toBeNull()
    expect(room.round?.number).toBe(3)

    // Win 2 more rounds for B to finish the match (3 wins total)
    expect(duelloPick(room, A, 2, 2000, sharedUlke)).toBe(true) // club 2
    expect(duelloPick(room, B, 2, 2000, sharedUlke)).toBe(true) // nation 2 -> [14]
    expect(duelloGuess(room, B, 14, 2100)).toBe(true)
    expect(room.score).toEqual([0, 2])

    expect(duelloPick(room, A, 4, 3000, sharedUlke)).toBe(true) // nation 4
    expect(duelloPick(room, B, 3, 3000, sharedUlke)).toBe(true) // club 3 -> [15]
    expect(duelloGuess(room, B, 15, 3100)).toBe(true)
    expect(room.phase).toBe("done")
    expect(room.score).toEqual([0, 3])
    expect(room.usedNations?.[0].length).toBeGreaterThan(0)
    expect(room.used?.[0].length).toBeGreaterThan(0)

    // Rematch resets used, usedNations, guessed, score, and preserves mode: "ulke"
    duelloReady(room, A, true)
    duelloReady(room, B, true)
    expect(room.phase).toBe("pick")
    expect(room.mode).toBe("ulke")
    expect(room.round?.number).toBe(1)
    expect(room.score).toEqual([0, 0])
    expect(room.used).toEqual([[], []])
    expect(room.usedNations).toEqual([[], []])
    expect(room.guessed).toEqual([[], []])
  })
})

// Dynamic paths keep workers/ and functions/ out of root tsc --noEmit (which excludes them and has no @cloudflare/workers-types).
const DUELLO_WORKER_MODULE = "../workers/duello/index"
const DUELLO_FUNCTION_MODULE = "../functions/api/duello"
const FLOOD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

function makeRoomCode(prefix: string, index: number): string {
  const suffixLen = 6 - prefix.length
  let n = index
  let suffix = ""
  for (let i = 0; i < suffixLen; i++) {
    suffix = FLOOD_ALPHABET[n % FLOOD_ALPHABET.length] + suffix
    n = Math.floor(n / FLOOD_ALPHABET.length)
  }
  return prefix + suffix
}

function makeUuid(index: number): string {
  const hex = index.toString(16).padStart(12, "0")
  return `00000000-0000-4000-8000-${hex}`
}

class HarnessSocket {
  readyState = 1
  attachment: unknown = null
  sent: string[] = []
  send(msg: string) {
    this.sent.push(msg)
  }
  close() {
    this.readyState = 3
  }
  serializeAttachment(value: unknown) {
    this.attachment = value
  }
  deserializeAttachment() {
    return this.attachment
  }
}

function createHarnessStorage(initial?: Record<string, unknown>) {
  const map = new Map<string, unknown>(Object.entries(initial ?? {}))
  return {
    map,
    alarm: null as number | null,
    async get<T>(keyOrKeys: string | string[]) {
      if (Array.isArray(keyOrKeys)) {
        const result = new Map<string, T>()
        for (const key of keyOrKeys) {
          if (map.has(key)) result.set(key, structuredClone(map.get(key)) as T)
        }
        return result
      }
      const value = map.get(keyOrKeys)
      return value === undefined ? undefined : (structuredClone(value) as T)
    },
    async put(keyOrEntries: string | Record<string, unknown>, value?: unknown) {
      if (typeof keyOrEntries === "string") map.set(keyOrEntries, structuredClone(value))
      else for (const [k, v] of Object.entries(keyOrEntries)) map.set(k, structuredClone(v))
    },
    async delete(key: string) {
      return map.delete(key)
    },
    async deleteAll() {
      map.clear()
    },
    async setAlarm(time: number) {
      this.alarm = time
    },
    async deleteAlarm() {
      this.alarm = null
    },
  }
}

function createHarnessCtx(storage: ReturnType<typeof createHarnessStorage>) {
  const sockets: HarnessSocket[] = []
  const pending: Promise<unknown>[] = []
  return {
    storage,
    sockets,
    blockConcurrencyWhile<T>(fn: () => Promise<T>) {
      const promise = fn()
      pending.push(promise)
      return promise
    },
    waitUntil(promise: Promise<unknown>) {
      pending.push(promise)
    },
    getWebSockets() {
      return sockets
    },
    acceptWebSocket(ws: HarnessSocket) {
      sockets.push(ws)
    },
    async flushPending() {
      while (pending.length > 0) {
        const batch = pending.splice(0, pending.length)
        await Promise.all(batch)
      }
    },
  }
}

async function createDuelloHarness() {
  const [{ DuelloLobby, DuelloRoom }, { onRequestGet }] = await Promise.all([
    import(DUELLO_WORKER_MODULE),
    import(DUELLO_FUNCTION_MODULE),
  ])

  const createdPairs: Array<[HarnessSocket, HarnessSocket]> = []
  class HarnessWebSocketPair {
    0: HarnessSocket
    1: HarnessSocket
    constructor() {
      const client = new HarnessSocket()
      const server = new HarnessSocket()
      this[0] = client
      this[1] = server
      createdPairs.push([client, server])
    }
  }
  vi.stubGlobal("WebSocketPair", HarnessWebSocketPair)

  const OriginalResponse = globalThis.Response
  const ResponseProxy = new Proxy(OriginalResponse, {
    construct(target, args: [BodyInit | null | undefined, (ResponseInit & { webSocket?: HarnessSocket })?]) {
      const [body, init] = args
      if (init?.status === 101) {
        return {
          status: 101,
          ok: false,
          webSocket: init.webSocket,
          headers: new Headers(),
        } as unknown as Response
      }
      return new target(body, init)
    },
  })
  vi.stubGlobal("Response", ResponseProxy)
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new OriginalResponse(JSON.stringify(DATA), { headers: { "Content-Type": "application/json" } }))
  )

  const lobbyStorage = createHarnessStorage()
  const lobbyCtx = createHarnessCtx(lobbyStorage)
  const lobby = new DuelloLobby(lobbyCtx, {})
  await lobbyCtx.flushPending()

  const lobbyNamespace = {
    idFromName: (name: string) => name,
    get: () => ({
      fetch: (input: string | Request, init?: RequestInit) =>
        lobby.fetch(typeof input === "string" ? new Request(input, init) : input),
    }),
  }

  const rooms = new Map<
    string,
    { room: InstanceType<typeof DuelloRoom>; ctx: ReturnType<typeof createHarnessCtx> }
  >()
  const roomNamespace = {
    idFromName: (name: string) => name,
    get: (code: string) => ({
      fetch: async (request: Request) => {
        let entry = rooms.get(code)
        if (!entry) {
          const ctx = createHarnessCtx(createHarnessStorage())
          const room = new DuelloRoom(ctx, { LOBBY: lobbyNamespace })
          await ctx.flushPending()
          entry = { room, ctx }
          rooms.set(code, entry)
        }
        return entry.room.fetch(request)
      },
    }),
  }

  const env = { DUELLO: roomNamespace, DUELLO_LOBBY: lobbyNamespace }

  async function openAndSit(
    code: string,
    token: string,
    name: string,
    options?: { mod?: "superlig" | "avrupa" | "ulke"; ip?: string; spoofedClientIp?: string }
  ) {
    const query = options?.mod ? `oda=${code}&mod=${options.mod}` : `oda=${code}`
    const headers: Record<string, string> = { Origin: "https://play.example.test", Upgrade: "websocket" }
    if (options?.ip) headers["CF-Connecting-IP"] = options.ip
    if (options?.spoofedClientIp) headers["X-Duello-Client-Ip"] = options.spoofedClientIp
    const res = await onRequestGet({
      env,
      request: new Request(`https://play.example.test/api/duello?${query}`, { headers }),
    })
    if (res.status !== 101) return { res, ws: null as HarnessSocket | null }
    const ws = createdPairs[createdPairs.length - 1][1]
    const entry = rooms.get(code)!
    await entry.room.webSocketMessage(ws, JSON.stringify({ t: "hello", token }))
    await entry.room.webSocketMessage(ws, JSON.stringify({ t: "sit", name }))
    return { res, ws }
  }

  async function closeRoom(code: string, ws: HarnessSocket) {
    const entry = rooms.get(code)!
    await entry.room.webSocketClose(ws)
  }

  async function flushAll() {
    await vi.advanceTimersByTimeAsync(3500)
    await lobbyCtx.flushPending()
    for (const { ctx } of rooms.values()) await ctx.flushPending()
  }

  return { env, lobby, lobbyStorage, onRequestGet, openAndSit, closeRoom, flushAll }
}

describe("düello lobby flood protection", () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it("keeps existing waiting room LEGT22 intact when one token opens and closes 20 flood rooms", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(100_000)

    const { env, lobbyStorage, onRequestGet, openAndSit, closeRoom, flushAll } = await createDuelloHarness()

    // 1. Register waiting room LEGT22 via GET /api/duello?oda=LEGT22 (hello + sit)
    const legit = await openAndSit("LEGT22", A, "Ali", { mod: "superlig" })
    expect(legit.res.status).toBe(101)

    // 2. Open 20 rooms TESTAA..TESTCE from one token (hello + sit), then close all 20
    const floodCodes = Array.from({ length: 20 }, (_, i) => makeRoomCode("TEST", i))
    const floodSockets: Array<{ code: string; ws: HarnessSocket }> = []
    for (let i = 0; i < floodCodes.length; i++) {
      vi.setSystemTime(100_000 + (i + 1) * 100)
      const opened = await openAndSit(floodCodes[i], B, "Spammer", { mod: "superlig" })
      expect(opened.res.status).toBe(101)
      floodSockets.push({ code: floodCodes[i], ws: opened.ws! })
    }
    await flushAll()

    // Even before closing, one token only occupies 1 open lobby slot alongside LEGT22
    const duringFloodRes = await onRequestGet({
      env,
      request: new Request("https://play.example.test/api/duello?liste=1"),
    })
    const duringFloodList = (await duringFloodRes.json()) as DuelloList
    expect(duringFloodList.open.map((r) => r.code)).toEqual([floodCodes[floodCodes.length - 1], "LEGT22"])

    for (const { code, ws } of floodSockets) await closeRoom(code, ws)
    await flushAll()

    // 3. Assert GET /api/duello?liste=1 still includes LEGT22 in open rooms and storage
    const afterCloseRes = await onRequestGet({
      env,
      request: new Request("https://play.example.test/api/duello?liste=1"),
    })
    const afterCloseList = (await afterCloseRes.json()) as DuelloList
    expect(afterCloseList.open.some((r) => r.code === "LEGT22")).toBe(true)

    const persisted = (lobbyStorage.map.get("rooms") as DuelloListing[] | undefined) ?? []
    expect(persisted.some((r) => r.code === "LEGT22")).toBe(true)
  })

  it("retains >20 distinct rooms in storage, protects Süper Lig listings from Avrupa floods, and omits internal metadata", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(200_000)

    const { env, lobbyStorage, onRequestGet, openAndSit, closeRoom, flushAll } = await createDuelloHarness()

    const legit = await openAndSit("LEGT22", A, "Ali", { mod: "superlig", ip: "198.51.100.1" })
    expect(legit.res.status).toBe(101)

    const avrupaRooms: Array<{ code: string; ws: HarnessSocket }> = []
    for (let i = 0; i < 25; i++) {
      vi.setSystemTime(200_000 + (i + 1) * 100)
      const code = makeRoomCode("AVRP", i)
      const opened = await openAndSit(code, makeUuid(i + 100), `Oyuncu${i}`, {
        mod: "avrupa",
        ip: `203.0.113.${i + 1}`,
      })
      expect(opened.res.status).toBe(101)
      avrupaRooms.push({ code, ws: opened.ws! })
    }
    await flushAll()

    // Storage holds all 26 rooms instead of truncating at 20
    const persisted = (lobbyStorage.map.get("rooms") as Array<Record<string, unknown>>) ?? []
    expect(persisted).toHaveLength(26)
    expect(persisted.some((r) => r.code === "LEGT22")).toBe(true)

    // GET /list without avrupa=1 still returns LEGT22
    const legacyRes = await onRequestGet({
      env,
      request: new Request("https://play.example.test/api/duello?liste=1"),
    })
    const legacyList = (await legacyRes.json()) as DuelloList
    expect(legacyList.open.map((r) => r.code)).toEqual(["LEGT22"])

    // GET /list?avrupa=1 applies 20-room display slice and strips ownerToken/clientIp metadata
    const avrupaRes = await onRequestGet({
      env,
      request: new Request("https://play.example.test/api/duello?liste=1&avrupa=1"),
    })
    const avrupaList = (await avrupaRes.json()) as DuelloList
    expect(avrupaList.open).toHaveLength(DUELLO_LIST_MAX)
    for (const room of avrupaList.open) {
      expect(room).not.toHaveProperty("ownerToken")
      expect(room).not.toHaveProperty("clientIp")
    }

    // Closing the 25 Avrupa rooms reveals LEGT22 again in avrupa=1
    for (const { code, ws } of avrupaRooms) await closeRoom(code, ws)
    await flushAll()

    const afterCloseRes = await onRequestGet({
      env,
      request: new Request("https://play.example.test/api/duello?liste=1&avrupa=1"),
    })
    const afterCloseList = (await afterCloseRes.json()) as DuelloList
    expect(afterCloseList.open.map((r) => r.code)).toEqual(["LEGT22"])
  })

  it("allows a small shared-NAT burst per IP (4 open rooms) while ignoring spoofed client IP headers", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(300_000)

    const { env, onRequestGet, openAndSit, flushAll } = await createDuelloHarness()

    await openAndSit("LEGT22", A, "Ali", { mod: "superlig", ip: "198.51.100.10" })

    const sharedIp = "198.51.100.77"
    const natCodes = Array.from({ length: 6 }, (_, i) => makeRoomCode("NATR", i))
    for (let i = 0; i < natCodes.length; i++) {
      vi.setSystemTime(300_000 + (i + 1) * 100)
      const opened = await openAndSit(natCodes[i], makeUuid(500 + i), `Nat${i}`, {
        mod: "superlig",
        ip: sharedIp,
        // Even if the caller tries to spoof a distinct X-Duello-Client-Ip per request, it must be overwritten.
        spoofedClientIp: `spoofed-${i}`,
      })
      expect(opened.res.status).toBe(101)
    }
    await flushAll()

    const res = await onRequestGet({
      env,
      request: new Request("https://play.example.test/api/duello?liste=1"),
    })
    const list = (await res.json()) as DuelloList
    const codes = list.open.map((r) => r.code)
    expect(codes).toContain("LEGT22")
    const keptNatCodes = codes.filter((c) => c.startsWith("NATR"))
    expect(keptNatCodes).toHaveLength(4)
    expect(keptNatCodes).toEqual([natCodes[5], natCodes[4], natCodes[3], natCodes[2]])
  })

  it("requires a matching browser origin for room upgrades", async () => {
    const { env, onRequestGet } = await createDuelloHarness()
    for (const origin of [null, "https://other.example.test"]) {
      const headers = new Headers({ Upgrade: "websocket" })
      if (origin) headers.set("Origin", origin)
      const request = new Request("https://play.example.test/api/duello?oda=ABCDEF", { headers })
      expect((await onRequestGet({ env, request })).status).toBe(403)
    }
  })

  it("rate limits rapid WebSocket upgrades per IP at the edge with 429 and recovers after the window", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(400_000)

    const { env, onRequestGet } = await createDuelloHarness()
    const attackerIp = "203.0.113.250"

    for (let i = 0; i < 15; i++) {
      const code = makeRoomCode("RATE", i)
      const res = await onRequestGet({
        env,
        request: new Request(`https://play.example.test/api/duello?oda=${code}`, {
          headers: { Origin: "https://play.example.test", Upgrade: "websocket", "CF-Connecting-IP": attackerIp },
        }),
      })
      expect(res.status).toBe(101)
    }

    const blocked = await onRequestGet({
      env,
      request: new Request(`https://play.example.test/api/duello?oda=${makeRoomCode("RATE", 99)}`, {
        headers: { Origin: "https://play.example.test", Upgrade: "websocket", "CF-Connecting-IP": attackerIp },
      }),
    })
    expect(blocked.status).toBe(429)
    expect(Number(blocked.headers.get("Retry-After"))).toBeGreaterThan(0)
    expect(blocked.headers.get("Cache-Control")).toBe("no-store")

    // Another IP is unaffected
    const otherIp = await onRequestGet({
      env,
      request: new Request(`https://play.example.test/api/duello?oda=${makeRoomCode("RATE", 98)}`, {
        headers: { Origin: "https://play.example.test", Upgrade: "websocket", "CF-Connecting-IP": "203.0.113.251" },
      }),
    })
    expect(otherIp.status).toBe(101)

    // After the 60s window expires, the first IP can connect again
    vi.setSystemTime(460_001)
    const recovered = await onRequestGet({
      env,
      request: new Request(`https://play.example.test/api/duello?oda=${makeRoomCode("RATE", 97)}`, {
        headers: { Origin: "https://play.example.test", Upgrade: "websocket", "CF-Connecting-IP": attackerIp },
      }),
    })
    expect(recovered.status).toBe(101)
  })

  it("keeps the owner's latest live listing independently of their waiting room", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(500_000)
    const { lobby, lobbyStorage } = await createDuelloHarness()
    const register = (code: string, live: boolean) => lobby.fetch(
      new Request("https://lobby/update", {
        method: "POST",
        body: JSON.stringify({
          code, ownerToken: "host", clientIp: "network",
          listing: { code, mode: "superlig", live, names: ["Ali", live ? "Berk" : null], score: [0, 0], watchers: 0 },
        }),
      })
    )
    const updates = [register("AAAAAA", false), register("BBBBBB", true), register("CCCCCC", true)]
    await vi.advanceTimersByTimeAsync(3500)
    await Promise.all(updates)
    const persisted = lobbyStorage.map.get("rooms") as DuelloListing[]
    expect(persisted.map((r) => r.code).sort()).toEqual(["AAAAAA", "CCCCCC"])
  })

  it("enforces the high storage safety ceiling by evicting oldest-idle open rooms first", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(500_000)

    const { lobby, lobbyStorage } = await createDuelloHarness()

    const updates: Promise<Response>[] = []
    // Add 1 oldest live room + 505 open rooms
    updates.push(
      lobby.fetch(
        new Request("https://lobby/update", {
          method: "POST",
          body: JSON.stringify({
            code: "LVEE22",
            listing: { code: "LVEE22", mode: "superlig", live: true, names: ["Ali", "Berk"], score: [1, 0], watchers: 0 },
          }),
        })
      )
    )

    for (let i = 0; i < 505; i++) {
      vi.setSystemTime(500_000 + (i + 1) * 10)
      const code = makeRoomCode("CP", i)
      updates.push(
        lobby.fetch(
          new Request("https://lobby/update", {
            method: "POST",
            body: JSON.stringify({
              code,
              listing: { code, mode: "superlig", live: false, names: ["Ali", null], score: [0, 0], watchers: 0 },
            }),
          })
        )
      )
    }

    await vi.advanceTimersByTimeAsync(3500)
    const responses = await Promise.all(updates)
    for (const res of responses) expect(res.ok).toBe(true)

    const persisted = (lobbyStorage.map.get("rooms") as DuelloListing[]) ?? []
    expect(persisted).toHaveLength(500)
    expect(persisted.some((r) => r.code === "LVEE22")).toBe(true)
    expect(persisted.some((r) => r.code === makeRoomCode("CP", 0))).toBe(false)
    expect(persisted.some((r) => r.code === makeRoomCode("CP", 504))).toBe(true)
  })

  it("lists Takım × Ülke rooms only when ulke=1 is requested while keeping older clients isolated", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(600_000)

    const { env, onRequestGet, openAndSit, flushAll } = await createDuelloHarness()
    expect((await openAndSit("SLGG22", A, "Ali", { mod: "superlig", ip: "198.51.100.1" })).res.status).toBe(101)
    expect((await openAndSit("AVRP22", B, "Berk", { mod: "avrupa", ip: "198.51.100.2" })).res.status).toBe(101)
    expect((await openAndSit("ULKE22", C, "Cem", { mod: "ulke", ip: "198.51.100.3" })).res.status).toBe(101)
    await flushAll()

    const superligOnly = (await (
      await onRequestGet({ env, request: new Request("https://play.example.test/api/duello?liste=1") })
    ).json()) as DuelloList
    expect(superligOnly.open.map((r) => r.code)).toEqual(["SLGG22"])

    const avrupaOnly = (await (
      await onRequestGet({ env, request: new Request("https://play.example.test/api/duello?liste=1&avrupa=1") })
    ).json()) as DuelloList
    expect(avrupaOnly.open.map((r) => r.code).sort()).toEqual(["AVRP22", "SLGG22"])

    const allModes = (await (
      await onRequestGet({ env, request: new Request("https://play.example.test/api/duello?liste=1&avrupa=1&ulke=1") })
    ).json()) as DuelloList
    expect(allModes.open.map((r) => r.code).sort()).toEqual(["AVRP22", "SLGG22", "ULKE22"])
    expect(allModes.open.find((r) => r.code === "ULKE22")?.mode).toBe("ulke")
  })
})
