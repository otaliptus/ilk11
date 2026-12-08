import path from "node:path"
import { ILK10_QUESTIONS } from "@/data/ilk10-questions"
import {
  ILK10_DATE_INSERTIONS,
  ILK10_DATE_OVERRIDES,
  getLiveIlk10QuestionsForDate,
  pickDailyIlk10Question,
} from "@/lib/ilk10"
import { dateKeyToDayIndex, dayIndexToDateKey, getGameForDifficulty, readRuntimePool } from "@/scripts/lib/ilk11-runtime.mjs"

export const ILK11_RANGE = { start: "2026-01-01", end: "2027-12-31" }
export const ILK10_RANGE = { start: "2026-02-01", end: "2027-12-31" }

export function dateKeys(start: string, end: string): string[] {
  const keys: string[] = []
  for (let day = dateKeyToDayIndex(start); day <= dateKeyToDayIndex(end); day += 1) {
    keys.push(dayIndexToDateKey(day))
  }
  return keys
}

export function turkeyNoon(dateKey: string): Date {
  return new Date(`${dateKey}T09:00:00Z`)
}

export function ilk10Picks(): Record<string, string> {
  const picks: Record<string, string> = {}
  for (const dateKey of dateKeys(ILK10_RANGE.start, ILK10_RANGE.end)) {
    const date = turkeyNoon(dateKey)
    const live = getLiveIlk10QuestionsForDate(ILK10_QUESTIONS, date)
    picks[dateKey] = pickDailyIlk10Question(live, date, ILK10_DATE_OVERRIDES, ILK10_DATE_INSERTIONS).question.id
  }
  return picks
}

export async function ilk11Picks(): Promise<Record<string, [string, string]>> {
  const root = path.resolve(__dirname, "../..")
  const pools = {
    easy: await readRuntimePool(path.join(root, "public/data/ilk11/easy.json"), "easy"),
    hard: await readRuntimePool(path.join(root, "public/data/ilk11/hard.json"), "hard"),
  }
  const picks: Record<string, [string, string]> = {}
  for (const dateKey of dateKeys(ILK11_RANGE.start, ILK11_RANGE.end)) {
    picks[dateKey] = [
      getGameForDifficulty(pools, "easy", dateKey as unknown as Date).sourceMatchId,
      getGameForDifficulty(pools, "hard", dateKey as unknown as Date).sourceMatchId,
    ]
  }
  return picks
}
