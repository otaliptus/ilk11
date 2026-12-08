import fs from "node:fs/promises"
import path from "node:path"
import { ilk10Picks, ilk11Picks } from "./ilk"

async function main() {
  const dir = path.resolve(__dirname)
  await fs.writeFile(path.join(dir, "ilk10.json"), `${JSON.stringify(ilk10Picks(), null, 1)}\n`)
  await fs.writeFile(path.join(dir, "ilk11.json"), `${JSON.stringify(await ilk11Picks(), null, 1)}\n`)
}

main()
