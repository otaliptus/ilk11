// Build-time only. Browsers receive ordered rows, never the transfer or appearance tables.
import fs from "node:fs"
import path from "node:path"
import type { PlayerIndexRow, RankedPlayerRow } from "@/lib/games/types"
import type { Europe } from "./avrupa"
import type { Rosters } from "./dataset"

const tr = new Intl.Collator("tr")
type Fees = Record<number, number>

function readFees(): Fees {
  const dir = path.resolve(__dirname, "../../data")
  const fees: Fees = JSON.parse(fs.readFileSync(path.join(dir, "player-search/fees.json"), "utf8"))
  // Pick up new Turkish transfers on normal data refreshes between archive updates.
  const local = JSON.parse(fs.readFileSync(path.join(dir, "ilk10-sources/transfers.json"), "utf8"))
  for (const { player, fee } of local) fees[player] = Math.max(fees[player] ?? 0, fee)
  return fees
}

// Europe has already been filled with league + Cup appearances by withSuperligAppearances.
// Count those club-seasons only once, then add the remaining Turkish clubs.
export function playerRanking(rosters: Rosters, europe: Europe, fees: Fees = readFees()) {
  const apps = new Map<number, number>()
  const add = (id: number, count: number) => apps.set(id, (apps.get(id) ?? 0) + count)
  for (const [id, , , count] of europe.stints) if (count) add(id, count)
  for (const stint of rosters.stints) if (!europe.clubs[stint.club]) add(stint.player, stint.apps)

  const compare = (a: number, b: number, nameA: string, nameB: string) =>
    (fees[b] ?? 0) - (fees[a] ?? 0) ||
    (apps.get(b) ?? 0) - (apps.get(a) ?? 0) ||
    tr.compare(nameA, nameB) ||
    a - b

  return {
    compare,
    compareRows: (a: PlayerIndexRow, b: PlayerIndexRow) => compare(a[0], b[0], a[1], b[1]),
  }
}

// Only Avrupa needs explicit positions, to interleave two independently fetched shards.
export function rankPlayerShard(rows: PlayerIndexRow[], order: Map<number, number>): RankedPlayerRow[] {
  return rows.map(([id, name, hint]): RankedPlayerRow => {
    const rank = order.get(id)!
    return hint ? [id, name, rank, hint] : [id, name, rank]
  }).sort((a, b) => a[2] - b[2])
}
