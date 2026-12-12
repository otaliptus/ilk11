// Düello: two players each pick a club, then race to name a player who played for both.
// Pure state machine: the room worker applies these and broadcasts duelloView to every socket.

export const DUELLO_GUESS_SECONDS = 20
export const DUELLO_PICK_SECONDS = 30
export const DUELLO_WINS = 3
export const DUELLO_NAME_MAX = 16
export const DUELLO_PLAYER_NAME_MAX = 64
export const DUELLO_CODE = /^[A-HJ-NP-Z2-9]{6}$/
const CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"

// Süper Lig clubs, or Avrupa: 100 European clubs. Same rules, different data.
export type DuelloMode = "superlig" | "avrupa"
export const DUELLO_AVRUPA_DIR = "duello-avrupa"
export const DUELLO_DATA: Record<DuelloMode, string> = { superlig: "duello.json", avrupa: `${DUELLO_AVRUPA_DIR}/*` }
export function duelloAvrupaClubFile(club: number): string {
  return `${DUELLO_AVRUPA_DIR}/${club}.json`
}

export function duelloMode(raw: unknown): DuelloMode {
  return raw === "avrupa" ? "avrupa" : "superlig"
}

export type SeatIndex = 0 | 1
// Private seat data stays with the room. Only DuelloSeatView goes to players.
export type DuelloSeat = { token: string; name: string; ready: boolean; clientIpHash?: string }
export type DuelloGuess = { player: number; ok: boolean; name?: string }
export type DuelloRound = {
  number: number
  teams: [number | null, number | null]
  guesses: [DuelloGuess | null, DuelloGuess | null]
  deadline: number | null
  answers: number[]
  answerNames?: Record<number, string>
  winner: SeatIndex | null
  // "pick": the loser did not pick a team in time.
  reason?: "pick"
}
export type DuelloPhase = "lobby" | "pick" | "guess" | "done"
export type DuelloNotice = "same" | "none" | null
export type DuelloRoom = {
  // Set by the first visitor; rooms from before modes have none and are Süper Lig.
  mode?: DuelloMode
  phase: DuelloPhase
  seats: [DuelloSeat | null, DuelloSeat | null]
  score: [number, number]
  round: DuelloRound | null
  last: DuelloRound | null
  notice: DuelloNotice
  // The two clubs behind the notice, by seat.
  rejected?: [number, number] | null
  // Clubs each player has already played this match; a club can be picked once.
  used?: [number[], number[]]
  // Footballers each player has already written this match; each can be written once.
  guessed?: [number[], number[]]
  // Set when a match ends.
  result?: DuelloResult | null
}

export type DuelloResult = { winner: SeatIndex; resigned: boolean }

export type DuelloSeatView = { name: string; ready: boolean; online: boolean }
export type DuelloView = {
  mode: DuelloMode
  phase: DuelloPhase
  you: SeatIndex | null
  seats: [DuelloSeatView | null, DuelloSeatView | null]
  score: [number, number]
  round: {
    number: number
    teams: [number | null, number | null]
    picked: [boolean, boolean]
    guesses: [DuelloGuess | null, DuelloGuess | null]
    deadline: number | null
  } | null
  last: DuelloRound | null
  playerNames?: Record<number, string>
  notice: DuelloNotice
  rejected: [number, number] | null
  used: [number[], number[]]
  guessed: [number[], number[]]
  result: DuelloResult | null
  watchers: number
  now: number
}

export function duelloRoom(): DuelloRoom {
  return { phase: "lobby", seats: [null, null], score: [0, 0], round: null, last: null, notice: null, used: [[], []], guessed: [[], []] }
}

// A new room takes the mode of the first visitor's link. It never changes after that.
export function duelloSetMode(room: DuelloRoom, raw: unknown): boolean {
  if (room.mode || room.phase !== "lobby" || room.seats[0] || room.seats[1]) return false
  room.mode = duelloMode(raw)
  return true
}

export function duelloCode(random: () => number = Math.random): string {
  let code = ""
  for (let i = 0; i < 6; i++) code += CODE_LETTERS[Math.floor(random() * CODE_LETTERS.length)]
  return code
}

export function duelloName(name: unknown): string {
  return typeof name === "string" ? name.replace(/\s+/g, " ").trim().slice(0, DUELLO_NAME_MAX) : ""
}

export function duelloPlayerName(name: unknown): string {
  return typeof name === "string" ? name.replace(/\s+/g, " ").trim().slice(0, DUELLO_PLAYER_NAME_MAX) : ""
}

export function seatOf(room: DuelloRoom, token: string): SeatIndex | null {
  if (room.seats[0]?.token === token) return 0
  if (room.seats[1]?.token === token) return 1
  return null
}

function newRound(number: number): DuelloRound {
  return { number, teams: [null, null], guesses: [null, null], deadline: null, answers: [], winner: null }
}

// Lobby only. A seat whose holder is offline can be taken.
export function duelloSit(
  room: DuelloRoom, token: string, rawName: unknown, online: Set<string>, clientIpHash?: string
): boolean {
  const name = duelloName(rawName)
  if (!name || room.phase !== "lobby") return false
  const own = seatOf(room, token)
  if (own !== null) {
    if (room.seats[own]?.name === name) return false
    room.seats[own] = { ...room.seats[own]!, name }
    return true
  }
  const free = room.seats.findIndex((seat) => !seat || !online.has(seat.token))
  if (free < 0) return false
  room.seats[free] = { token, name, ready: false, ...(clientIpHash ? { clientIpHash } : {}) }
  return true
}

export function duelloStand(room: DuelloRoom, token: string): boolean {
  const own = seatOf(room, token)
  if (own === null || room.phase !== "lobby") return false
  room.seats[own] = null
  return true
}

// Lobby: ready to start. Done: ready for a rematch. Starts once both are ready.
export function duelloReady(room: DuelloRoom, token: string, ready: boolean): boolean {
  const own = seatOf(room, token)
  if (own === null || (room.phase !== "lobby" && room.phase !== "done")) return false
  if (room.seats[own]?.ready === ready) return false
  room.seats[own] = { ...room.seats[own]!, ready }
  const [a, b] = room.seats
  if (a?.ready && b?.ready) {
    room.seats = [{ ...a, ready: false }, { ...b, ready: false }]
    room.phase = "pick"
    room.score = [0, 0]
    room.round = newRound(1)
    room.last = null
    room.notice = null
    room.used = [[], []]
    room.guessed = [[], []]
    room.result = null
  }
  return true
}

// During a match: the other player wins.
export function duelloResign(room: DuelloRoom, token: string): boolean {
  const own = seatOf(room, token)
  if (own === null || (room.phase !== "pick" && room.phase !== "guess")) return false
  room.phase = "done"
  room.round = null
  room.notice = null
  room.result = { winner: own === 0 ? 1 : 0, resigned: true }
  room.seats = room.seats.map((seat) => (seat ? { ...seat, ready: false } : null)) as DuelloRoom["seats"]
  return true
}

// A player leaves the match: back to the lobby, their seat is freed.
export function duelloQuit(room: DuelloRoom, token: string): boolean {
  const own = seatOf(room, token)
  if (own === null) return false
  room.seats[own] = null
  const other = room.seats[own === 0 ? 1 : 0]
  if (other) room.seats[own === 0 ? 1 : 0] = { ...other, ready: false }
  room.phase = "lobby"
  room.round = null
  room.notice = null
  return true
}

function finish(room: DuelloRoom, winner: SeatIndex | null, reason?: "pick") {
  const round = room.round!
  round.winner = winner
  round.deadline = null
  if (reason) round.reason = reason
  room.last = round
  room.notice = null
  if (winner !== null) room.score[winner] += 1
  if (winner !== null && room.score[winner] >= DUELLO_WINS) {
    room.phase = "done"
    room.result = { winner, resigned: false }
    room.round = null
    room.seats = room.seats.map((seat) => (seat ? { ...seat, ready: false } : null)) as DuelloRoom["seats"]
  } else {
    room.phase = "pick"
    room.round = newRound(round.number + 1)
  }
}

export type DuelloSharedResult = number[] | { answers: number[]; names?: Record<number, string> }

// `shared` lists the players who played for both clubs.
export function duelloPick(
  room: DuelloRoom,
  token: string,
  team: number,
  now: number,
  shared: (a: number, b: number) => DuelloSharedResult
): boolean {
  const own = seatOf(room, token)
  const round = room.round
  if (own === null || room.phase !== "pick" || !round || round.teams[own] !== null) return false
  if (room.used?.[own].includes(team)) return false
  round.teams[own] = team
  const [a, b] = round.teams
  if (a === null || b === null) {
    round.deadline ??= now + DUELLO_PICK_SECONDS * 1000
    return true
  }
  const sharedResult = a === b ? [] : shared(a, b)
  const answers = Array.isArray(sharedResult) ? sharedResult : sharedResult.answers
  const answerNames = Array.isArray(sharedResult) ? undefined : sharedResult.names
  const used = room.used ?? [[], []]
  if (!answers.length) {
    room.notice = a === b ? "same" : "none"
    room.rejected = [a, b]
    // Two clubs with no shared player are used up; the same club is not.
    if (a !== b) room.used = [[...used[0], a], [...used[1], b]]
    round.teams = [null, null]
    round.deadline = null
    return true
  }
  room.notice = null
  room.used = [[...used[0], a], [...used[1], b]]
  round.answers = answers
  if (answerNames && Object.keys(answerNames).length > 0) round.answerNames = answerNames
  round.deadline = now + DUELLO_GUESS_SECONDS * 1000
  room.phase = "guess"
  return true
}

export function duelloGuess(room: DuelloRoom, token: string, player: number, now: number, name?: string): boolean {
  const own = seatOf(room, token)
  const round = room.round
  if (own === null || room.phase !== "guess" || !round || round.guesses[own] || now >= (round.deadline ?? 0)) return false
  const guessed = room.guessed ?? [[], []]
  if (guessed[own].includes(player)) return false
  room.guessed = guessed.map((list, index) => (index === own ? [...list, player] : list)) as [number[], number[]]
  const ok = round.answers.includes(player)
  const resolvedName = round.answerNames?.[player] || duelloPlayerName(name)
  round.guesses[own] = resolvedName ? { player, ok, name: resolvedName } : { player, ok }
  if (ok) finish(room, own)
  else if (round.guesses[0] && round.guesses[1]) finish(room, null)
  return true
}

// Called when the deadline passes: no correct guess skips the round,
// and a player who did not pick in time loses it.
export function duelloTick(room: DuelloRoom, now: number): boolean {
  const round = room.round
  if (!round?.deadline || now < round.deadline) return false
  if (room.phase === "guess") {
    finish(room, null)
    return true
  }
  if (room.phase === "pick") {
    const picker = round.teams[0] !== null ? 0 : round.teams[1] !== null ? 1 : null
    if (picker === null) round.deadline = null
    else finish(room, picker, "pick")
    return true
  }
  return false
}

export function duelloView(room: DuelloRoom, token: string | null, online: Set<string>, watchers: number, now: number): DuelloView {
  const you = token ? seatOf(room, token) : null
  const round = room.round
  const picking = room.phase === "pick"
  const playerNames: Record<number, string> = {}
  if (round) {
    for (const guess of round.guesses) {
      if (guess?.name) playerNames[guess.player] = guess.name
    }
  }
  let last: DuelloRound | null = null
  if (room.last) {
    if (room.last.answerNames) Object.assign(playerNames, room.last.answerNames)
    for (const guess of room.last.guesses) {
      if (guess?.name) playerNames[guess.player] = guess.name
    }
    if (room.last.answerNames) {
      last = {
        number: room.last.number,
        teams: room.last.teams,
        guesses: room.last.guesses,
        deadline: room.last.deadline,
        answers: room.last.answers,
        winner: room.last.winner,
        ...(room.last.reason ? { reason: room.last.reason } : {}),
      }
    } else {
      last = room.last
    }
  }
  const hasNames = Object.keys(playerNames).length > 0
  return {
    mode: room.mode ?? "superlig",
    phase: room.phase,
    you,
    seats: room.seats.map((seat) => (seat ? { name: seat.name, ready: seat.ready, online: online.has(seat.token) } : null)) as DuelloView["seats"],
    score: room.score,
    round: round
      ? {
          number: round.number,
          // Picks stay hidden until both are in.
          teams: round.teams.map((team, index) => (picking && index !== you ? null : team)) as [number | null, number | null],
          picked: round.teams.map((team) => team !== null) as [boolean, boolean],
          guesses: round.guesses,
          deadline: round.deadline,
        }
      : null,
    last,
    ...(hasNames ? { playerNames } : {}),
    notice: room.notice,
    rejected: room.notice ? room.rejected ?? null : null,
    used: room.used ?? [[], []],
    guessed: room.guessed ?? [[], []],
    result: room.phase === "done" ? room.result ?? { winner: room.score[0] > room.score[1] ? 0 : 1, resigned: false } : null,
    watchers,
    now,
  }
}

export type DuelloClientMessage =
  | { t: "hello"; token: string }
  | { t: "sit"; name: string }
  | { t: "stand" }
  | { t: "ready"; on: boolean }
  | { t: "pick"; team: number }
  | { t: "guess"; player: number; name?: string }
  | { t: "quit" }
  | { t: "resign" }

export type DuelloServerMessage = { t: "state"; view: DuelloView } | { t: "error"; text: string }

// Compact data file: club id → [player id, apps], every season in the data.
export type DuelloData = { clubs: Record<string, [number, number][]> }
// Per-club Avrupa shard row: [player id, apps, display name].
export type DuelloClubRow = [number, number, string]

export function duelloShared(data: DuelloData, a: number, b: number): number[] {
  const left = new Map(data.clubs[a] ?? [])
  return (data.clubs[b] ?? [])
    .filter(([player]) => left.has(player))
    .map(([player, apps]) => [player, apps + left.get(player)!])
    .sort((x, y) => y[1] - x[1] || x[0] - y[0])
    .map(([player]) => player)
}

export function duelloSharedRosters(
  a: DuelloClubRow[],
  b: DuelloClubRow[]
): { answers: number[]; names: Record<number, string> } {
  const left = new Map<number, [number, string]>()
  for (const [player, apps, name] of a) left.set(player, [apps, name])
  const shared: [number, number, string][] = []
  for (const [player, apps, name] of b) {
    const match = left.get(player)
    if (match) shared.push([player, apps + match[0], name || match[1]])
  }
  shared.sort((x, y) => y[1] - x[1] || x[0] - y[0])
  const answers: number[] = []
  const names: Record<number, string> = {}
  for (const [player, , name] of shared) {
    answers.push(player)
    if (name) names[player] = name
  }
  return { answers, names }
}

// The public room list on the start screen: rooms with one player waiting, and matches being played.
export const DUELLO_LIST_MAX = 20
export const DUELLO_LIST_TTL_MS = 60 * 60 * 1000
export type DuelloListing = {
  code: string
  // Missing on listings from before modes.
  mode?: DuelloMode
  live: boolean
  names: [string | null, string | null]
  score: [number, number]
  watchers: number
  // When the room last reported, set by the list.
  at: number
}
export type DuelloList = { open: DuelloListing[]; live: DuelloListing[] }

export function duelloListing(
  room: DuelloRoom,
  code: string,
  online: Set<string>,
  sockets: number,
  watchers: number
): Omit<DuelloListing, "at"> | null {
  if (sockets === 0) return null
  const mode = room.mode
  if (room.phase === "pick" || room.phase === "guess") {
    return { code, mode, live: true, names: room.seats.map((seat) => seat?.name ?? null) as DuelloListing["names"], score: room.score, watchers }
  }
  if (room.phase !== "lobby") return null
  const names = room.seats.map((seat) => (seat && online.has(seat.token) ? seat.name : null)) as DuelloListing["names"]
  if (names.filter(Boolean).length !== 1) return null
  return { code, mode, live: false, names, score: [0, 0], watchers }
}

// Pages from before modes ask without `avrupa` and get only Süper Lig rooms.
export function duelloList(rooms: DuelloListing[], now: number, avrupa = true): DuelloList {
  const fresh = rooms
    .filter((room) => now - room.at < DUELLO_LIST_TTL_MS && (avrupa || (room.mode ?? "superlig") === "superlig"))
    .sort((a, b) => b.at - a.at)
  return {
    open: fresh.filter((room) => !room.live).slice(0, DUELLO_LIST_MAX),
    live: fresh.filter((room) => room.live).slice(0, DUELLO_LIST_MAX),
  }
}

export const DUELLO_LIST_URL = "/api/duello?liste=1&avrupa=1"
export const DUELLO_LIST_POLL_MS = 5000

export type RoomListPollingTarget = {
  readonly hidden: boolean
  addEventListener: (type: "visibilitychange", listener: () => void) => void
  removeEventListener: (type: "visibilitychange", listener: () => void) => void
}

export function startRoomListPolling(
  onList: (next: DuelloList) => void,
  options?: {
    doc?: RoomListPollingTarget
    fetchImpl?: typeof fetch
    intervalMs?: number
    url?: string
  }
): () => void {
  const doc = options?.doc ?? (globalThis as { document?: RoomListPollingTarget }).document
  if (!doc) return () => {}
  const fetchImpl = options?.fetchImpl ?? fetch
  const intervalMs = options?.intervalMs ?? DUELLO_LIST_POLL_MS
  const url = options?.url ?? DUELLO_LIST_URL

  let cancelled = false
  let inFlight = false
  let controller: AbortController | null = null
  let intervalId: ReturnType<typeof setInterval> | null = null

  const load = () => {
    if (cancelled || doc.hidden || inFlight) return
    inFlight = true
    const nextController = new AbortController()
    controller = nextController
    fetchImpl(url, { signal: nextController.signal })
      .then((res) => (res.ok ? (res.json() as Promise<DuelloList>) : null))
      .then((next) => {
        if (!cancelled && !nextController.signal.aborted && next) onList(next)
      })
      .catch(() => {})
      .finally(() => {
        if (controller === nextController) {
          controller = null
          inFlight = false
        }
      })
  }

  const stop = () => {
    if (intervalId !== null) {
      clearInterval(intervalId)
      intervalId = null
    }
    if (controller) {
      const active = controller
      controller = null
      inFlight = false
      active.abort()
    }
  }

  const start = () => {
    if (cancelled || doc.hidden) return
    load()
    if (intervalId === null) intervalId = setInterval(load, intervalMs)
  }

  const handleVisibilityChange = () => {
    if (doc.hidden) stop()
    else start()
  }

  doc.addEventListener("visibilitychange", handleVisibilityChange)
  if (!doc.hidden) start()

  return () => {
    cancelled = true
    stop()
    doc.removeEventListener("visibilitychange", handleVisibilityChange)
  }
}
