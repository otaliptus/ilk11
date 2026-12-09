import { describe, expect, it } from "vitest"
import {
  DUELLO_CODE,
  DUELLO_GUESS_SECONDS,
  DUELLO_LIST_TTL_MS,
  DUELLO_PICK_SECONDS,
  type DuelloData,
  type DuelloRoom,
  duelloCode,
  duelloGuess,
  duelloList,
  duelloListing,
  duelloMode,
  duelloPick,
  duelloQuit,
  duelloReady,
  duelloResign,
  duelloRoom,
  duelloSetMode,
  duelloShared,
  duelloSit,
  duelloStand,
  duelloTick,
  duelloView,
} from "@/lib/games/duello"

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
    expect(duelloMode("superlig")).toBe("superlig")
    expect(duelloMode(null)).toBe("superlig")
    expect(duelloMode("AVRUPA")).toBe("superlig")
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

  it("lists the mode and hides Avrupa rooms from pages that do not ask for them", () => {
    const room = duelloRoom()
    duelloSetMode(room, "avrupa")
    duelloSit(room, A, "Ali", online)
    expect(duelloListing(room, "ABCDEF", online, 1, 0)?.mode).toBe("avrupa")
    const base = { names: ["Ali", null] as [string | null, string | null], score: [0, 0] as [number, number], watchers: 0, live: false }
    const rooms = [
      { ...base, code: "AAAAAA", at: 1000 },
      { ...base, code: "BBBBBB", mode: "superlig" as const, at: 2000 },
      { ...base, code: "CCCCCC", mode: "avrupa" as const, at: 3000 },
    ]
    expect(duelloList(rooms, 5000).open.map((listing) => listing.code)).toEqual(["CCCCCC", "BBBBBB", "AAAAAA"])
    expect(duelloList(rooms, 5000, false).open.map((listing) => listing.code)).toEqual(["BBBBBB", "AAAAAA"])
  })
})
