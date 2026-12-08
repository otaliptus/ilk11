import fs from "node:fs"
import path from "node:path"
import type { NewGameKey } from "@/lib/games/types"

export type Schedule<T> = { start: string; days: Record<string, T> }

export function scheduleFile(game: NewGameKey): string {
  return path.join(process.env.SCHEDULE_DIR ?? path.resolve(__dirname, "../../data/schedule"), `${game}.json`)
}

export function readSchedule<T>(game: NewGameKey): Schedule<T> | null {
  const file = scheduleFile(game)
  if (!fs.existsSync(file)) return null
  return JSON.parse(fs.readFileSync(file, "utf8")) as Schedule<T>
}

export function addDays(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split("-").map(Number)
  const date = new Date(Date.UTC(year, month - 1, day) + days * 86_400_000)
  return date.toISOString().slice(0, 10)
}

export function dayNumber(start: string, dateKey: string): number {
  const toDay = (key: string) => {
    const [year, month, day] = key.split("-").map(Number)
    return Date.UTC(year, month - 1, day) / 86_400_000
  }
  return toDay(dateKey) - toDay(start) + 1
}
