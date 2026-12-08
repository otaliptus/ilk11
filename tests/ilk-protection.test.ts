import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { decodeIlk11RuntimePool, getGameForDifficulty } from "@/lib/ilk11"
import { ilk10Picks, ilk11Picks, turkeyNoon } from "./golden/ilk"

const goldenDir = path.join(__dirname, "golden")
const readGolden = (name: string) => JSON.parse(fs.readFileSync(path.join(goldenDir, name), "utf8"))

describe("ilk11 daily picks", () => {
  it("match the locked schedule", async () => {
    expect(await ilk11Picks()).toEqual(readGolden("ilk11.json"))
  })

  it("client fallback matches the build script", () => {
    const root = path.join(__dirname, "..")
    const pools = {
      easy: decodeIlk11RuntimePool(JSON.parse(fs.readFileSync(path.join(root, "public/data/ilk11/easy.json"), "utf8")), "easy"),
      hard: decodeIlk11RuntimePool(JSON.parse(fs.readFileSync(path.join(root, "public/data/ilk11/hard.json"), "utf8")), "hard"),
    }
    const golden = readGolden("ilk11.json") as Record<string, [string, string]>
    for (const dateKey of Object.keys(golden).filter((_, index) => index % 15 === 0)) {
      const date = turkeyNoon(dateKey)
      expect([
        getGameForDifficulty(pools, "easy", date).sourceMatchId,
        getGameForDifficulty(pools, "hard", date).sourceMatchId,
      ]).toEqual(golden[dateKey])
    }
  })
})

describe("ilk10 daily picks", () => {
  it("match the locked schedule", () => {
    expect(ilk10Picks()).toEqual(readGolden("ilk10.json"))
  })
})
