import { eraClubName } from "@/lib/games/club-names"
import type { KopruPlayer, KopruPuzzle } from "@/lib/games/types"

export const KOPRU_GUESSES = 6
export const KOPRU_FIRST_SEASON = 2000
export const KOPRU_LAST_SEASON = 2025
export const KOPRU_MIN_APPS = 10

// public/data/games/squads.json: club names, then [club, season, ...players with 10+ apps] per club-season.
export type KopruSquads = { clubs: Record<string, string>; squads: number[][] }

export type KopruLink = { club: string; season: number }

// Squads by player, in season order.
export type KopruTeams = { squads: KopruSquads; byPlayer: Map<number, number[]> }

export function kopruTeams(squads: KopruSquads): KopruTeams {
  const byPlayer = new Map<number, number[]>()
  squads.squads.forEach((squad, index) => {
    for (const player of squad.slice(2)) {
      const list = byPlayer.get(player) ?? []
      list.push(index)
      byPlayer.set(player, list)
    }
  })
  return { squads, byPlayer }
}

// The first club-season both played in, or null if they were never teammates.
export function kopruLink(teams: KopruTeams, a: number, b: number): KopruLink | null {
  const other = new Set(teams.byPlayer.get(b) ?? [])
  const index = (teams.byPlayer.get(a) ?? []).find((squad) => other.has(squad))
  if (index === undefined) return null
  const [club, season] = teams.squads.squads[index]
  return { club: eraClubName(club, season) ?? teams.squads.clubs[club] ?? String(club), season }
}

export function kopruLinkLabel(link: KopruLink): string {
  return `${link.club} ${link.season}/${String(link.season + 1).slice(-2)}`
}

// ok is from the old one-sided rules and is ignored; the board is rebuilt from the guesses.
export type KopruGuess = { player: number; name: string; ok?: boolean }

export type KopruState = { guesses: KopruGuess[] }

export type KopruResult = "ok" | "no" | "duplicate" | "over"

export type KopruSide = "a" | "b"

// A placed guess, linked to a teammate already on the same side.
export type KopruNode = { player: number; name: string; side: KopruSide; parent: number; link: KopruLink }

export type KopruBoard = {
  nodes: KopruNode[]
  // Guesses with no teammate on the board yet.
  pending: KopruGuess[]
  // The teammates that join the two sides.
  bridge: { a: number; b: number } | null
}

export function kopruInitialState(): KopruState {
  return { guesses: [] }
}

export function kopruPuzzleId(puzzle: KopruPuzzle): string {
  return `${puzzle.a.id}-${puzzle.b.id}`
}

// Each guess joins the side of its first teammate on the board; waiting guesses join as soon as one appears.
export function kopruBoard(puzzle: KopruPuzzle, state: KopruState, teams: KopruTeams): KopruBoard {
  const nodes: KopruNode[] = []
  const sides = new Map<number, KopruSide>([
    [puzzle.a.id, "a"],
    [puzzle.b.id, "b"],
  ])
  let pending: KopruGuess[] = []
  let bridge: KopruBoard["bridge"] = null

  const place = (guess: KopruGuess): boolean => {
    const links = [...sides]
      .map(([id, side]) => ({ id, side, link: kopruLink(teams, id, guess.player) }))
      .filter((entry): entry is { id: number; side: KopruSide; link: KopruLink } => entry.link !== null)
    if (links.length === 0) return false
    const first = links[0]
    nodes.push({ player: guess.player, name: guess.name, side: first.side, parent: first.id, link: first.link })
    sides.set(guess.player, first.side)
    const other = links.find((entry) => entry.side !== first.side)
    if (other && !bridge) bridge = first.side === "a" ? { a: guess.player, b: other.id } : { a: other.id, b: guess.player }
    return true
  }

  for (const guess of state.guesses) {
    if (bridge) break
    if (!place(guess)) {
      pending.push(guess)
      continue
    }
    for (let changed = true; changed && !bridge; ) {
      changed = false
      const waiting = pending.find((entry) => place(entry))
      if (waiting) {
        pending = pending.filter((entry) => entry.player !== waiting.player)
        changed = true
      }
    }
  }
  return { nodes, pending, bridge }
}

// a to b through the board, once the sides are joined.
export function kopruPath(puzzle: KopruPuzzle, board: KopruBoard): KopruPlayer[] | null {
  if (!board.bridge) return null
  const byId = new Map(board.nodes.map((node) => [node.player, node]))
  const toRoot = (id: number) => {
    const list: KopruPlayer[] = []
    for (let node = byId.get(id); node; node = byId.get(node.parent)) list.push({ id: node.player, name: node.name })
    return list
  }
  return [puzzle.a, ...toRoot(board.bridge.a).reverse(), ...toRoot(board.bridge.b), puzzle.b]
}

export function kopruSolved(puzzle: KopruPuzzle, state: KopruState, teams: KopruTeams): boolean {
  return kopruBoard(puzzle, state, teams).bridge !== null
}

export function kopruFinished(puzzle: KopruPuzzle, state: KopruState, teams: KopruTeams): boolean {
  return kopruSolved(puzzle, state, teams) || state.guesses.length >= KOPRU_GUESSES
}

export function kopruGuess(
  puzzle: KopruPuzzle,
  state: KopruState,
  teams: KopruTeams,
  guess: { player: number; name: string }
): { state: KopruState; result: KopruResult } {
  if (kopruFinished(puzzle, state, teams)) return { state, result: "over" }
  if ([puzzle.a.id, puzzle.b.id, ...state.guesses.map((entry) => entry.player)].includes(guess.player)) {
    return { state, result: "duplicate" }
  }
  const next = { guesses: [...state.guesses, { player: guess.player, name: guess.name }] }
  const placed = kopruBoard(puzzle, next, teams).nodes.some((node) => node.player === guess.player)
  return { state: next, result: placed ? "ok" : "no" }
}

export function kopruScore(puzzle: KopruPuzzle, state: KopruState, teams: KopruTeams): number {
  return kopruSolved(puzzle, state, teams) ? KOPRU_GUESSES + 1 - state.guesses.length : 0
}

export function kopruShareText(
  puzzle: KopruPuzzle,
  state: KopruState,
  teams: KopruTeams,
  number: number,
  url: string
): string {
  const board = kopruBoard(puzzle, state, teams)
  const placed = new Set(board.nodes.map((node) => node.player))
  const used = board.bridge ? state.guesses.length : "X"
  const squares = state.guesses.map((guess) => (placed.has(guess.player) ? "🟩" : "🟥")).join("")
  return [`Köprü #${number}`, `${used}/${KOPRU_GUESSES} · en kısa ${puzzle.route.length}`, squares, url].join("\n")
}
