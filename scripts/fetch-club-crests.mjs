#!/usr/bin/env node
// Downloads club crests for public/crests/{id}.png from Transfermarkt (the dataset source).
// Transfermarkt only publishes PNG crests. Ids come from data/superlig/clubs.json.
// Usage: node scripts/fetch-club-crests.mjs [--refresh]

import fs from "node:fs/promises"
import path from "node:path"

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..")
const OUT_DIR = path.join(ROOT, "public", "crests")
const refresh = process.argv.includes("--refresh")

async function readJson(file) {
  return JSON.parse(await fs.readFile(file, "utf8"))
}

const clubIds = Object.keys(await readJson(path.join(ROOT, "data", "superlig", "clubs.json")))
await fs.mkdir(OUT_DIR, { recursive: true })

let fetched = 0
let kept = 0
const failed = []
for (const id of clubIds) {
  const target = path.join(OUT_DIR, `${id}.png`)
  if (!refresh) {
    try {
      await fs.access(target)
      kept += 1
      continue
    } catch {
      // missing: fetch below
    }
  }
  const url = `https://img.a.transfermarkt.technology/wappen/big/${id}.png`
  const res = await fetch(url, { headers: { "user-agent": "Mozilla/5.0" } })
  if (!res.ok) {
    failed.push(`${id}: HTTP ${res.status}`)
    continue
  }
  const bytes = Buffer.from(await res.arrayBuffer())
  if (!bytes.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) {
    failed.push(`${id}: not a PNG`)
    continue
  }
  await fs.writeFile(target, bytes)
  fetched += 1
  // Be polite to the CDN; this is only run by hand when a club is missing.
  await new Promise((resolve) => setTimeout(resolve, 200))
}

console.log(`[crests] fetched=${fetched} kept=${kept} failed=${failed.length}`)
for (const line of failed) console.error(`[crests] ${line}`)
process.exit(failed.length > 0 ? 1 : 0)
