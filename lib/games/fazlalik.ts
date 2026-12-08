import { hash32 } from "@/lib/games/rng"
import type { FazlalikPuzzle } from "@/lib/games/types"

// Picked player id per round.
export type FazlalikState = { picks: number[] }

export function fazlalikInitialState(): FazlalikState {
  return { picks: [] }
}

export function fazlalikPuzzleId(puzzle: FazlalikPuzzle): string {
  return hash32(puzzle.rounds.map((round) => `${round.odd}:${round.players.map((player) => player.id).join(",")}`).join("|")).toString(36)
}

export function fazlalikFinished(puzzle: FazlalikPuzzle, state: FazlalikState): boolean {
  return state.picks.length >= puzzle.rounds.length
}

export function fazlalikPick(puzzle: FazlalikPuzzle, state: FazlalikState, player: number): FazlalikState {
  const round = puzzle.rounds[state.picks.length]
  if (!round || !round.players.some((entry) => entry.id === player)) return state
  return { picks: [...state.picks, player] }
}

export function fazlalikScore(puzzle: FazlalikPuzzle, state: FazlalikState): number {
  return state.picks.filter((pick, index) => pick === puzzle.rounds[index]?.odd).length
}

export function fazlalikShareText(puzzle: FazlalikPuzzle, state: FazlalikState, number: number, url: string): string {
  const marks = state.picks.map((pick, index) => (pick === puzzle.rounds[index]?.odd ? "🟩" : "🟥")).join("")
  return [`Fazlalık #${number}`, `${fazlalikScore(puzzle, state)}/${puzzle.rounds.length}`, marks, url].join("\n")
}

export function fazlalikSeasonLabel(season: number): string {
  return `${season}/${String(season + 1).slice(-2)}`
}

// Consecutive seasons as one range: 2014/15–2016/17, 2019/20.
export function fazlalikSeasons(seasons: number[]): string {
  const runs: number[][] = []
  for (const season of [...seasons].sort((a, b) => a - b)) {
    const run = runs.at(-1)
    if (run && run.at(-1) === season - 1) run.push(season)
    else runs.push([season])
  }
  return runs
    .map((run) =>
      run.length === 1 ? fazlalikSeasonLabel(run[0]) : `${fazlalikSeasonLabel(run[0])}–${fazlalikSeasonLabel(run.at(-1)!)}`
    )
    .join(", ")
}
