// Rebuild the picker snapshot outside CI. See README.md for the bulk CSV inputs.
import fs from "node:fs"
import readline from "node:readline"
import { csvFields } from "../europe/dataset.mjs"
import { get as getTransfermarkt, parseTransfers } from "../ilk10/fetch.mjs"

const CACHE = "pipeline/.cache/fees"
const read = (file) => JSON.parse(fs.readFileSync(file, "utf8"))
const { season: currentSeason, through } = read("data/superlig/snapshot.json")
const registry = read("registry/output/autocomplete-runtime.json").byEntityType.player

// Stream only the columns we need. leagues.csv concatenates one file per league-season.
async function* rows(file, columns) {
  const lines = readline.createInterface({ input: fs.createReadStream(`${CACHE}/${file}.csv`), crlfDelay: Infinity })
  let indexes
  for await (const line of lines) {
    if (!line) continue
    const values = csvFields(line)
    if (!indexes) {
      indexes = columns.map((key) => values.indexOf(key))
      if (indexes.includes(-1)) throw new Error(`${file}: unexpected columns`)
    } else if (values[indexes[0]] !== columns[0]) {
      yield indexes.map((index) => values[index])
    }
  }
}

const transfermarktId = (id) => Number(id.match(/^player:tm-(?:historical-)?(\d+)(?:-|$)/)?.[1])
const tmPlayers = new Map()
const fbPlayers = new Map()
for (const { id } of registry) {
  const tm = transfermarktId(id)
  const fb = id.match(/^player:fbref-([0-9a-f]{8})-/)
  if (tm) tmPlayers.set(tm, id)
  if (fb) fbPlayers.set(fb[1], id)
}

// Map only provider IDs. A name match alone can conflate two players.
const links = new Map()
for await (const [tm, fb, verified] of rows("people", ["key_transfermarkt", "key_fbref", "key_fbref_verified"])) {
  if (!Number.isSafeInteger(Number(tm)) || Number(tm) <= 0) continue
  for (const key of [fb, verified]) {
    if (!fbPlayers.has(key)) continue
    if (!links.has(key)) links.set(key, new Set())
    links.get(key).add(Number(tm))
  }
}
const merged = {}
const standalone = {}
for (const [key, ids] of links) {
  if (ids.size !== 1) continue
  const [id] = ids
  const fb = fbPlayers.get(key)
  if (tmPlayers.has(id)) merged[fb] = tmPlayers.get(id)
  else standalone[fb] = id
}

const players = new Set([
  ...Object.keys(read("data/europe/players.json")).map(Number),
  ...Object.keys(read("data/superlig/players.json")).map(Number),
  ...Object.keys(read("data/superlig/cup.json").players).map(Number),
  ...tmPlayers.keys(),
  ...read("data/ilk10/player-updates.json").map(({ id }) => transfermarktId(id)).filter(Boolean),
  ...Object.values(standalone),
])
const fees = {}
function add(player, euros) {
  const id = Number(player)
  const fee = Number(euros)
  if (id > 0 && players.has(id) && Number.isSafeInteger(fee) && fee > (fees[id] ?? 0)) fees[id] = fee
}

const loanFees = new Set()
function loan(id, fee) {
  if (Number(fee) > 0) loanFees.add(`${id}:${Number(fee)}`)
}

for await (const [id, fee, type] of rows("global", ["player_id", "transfer_fee", "transfer_type"])) {
  if (type === "Not loan") add(id, fee)
  if (type === "Loan") loan(id, fee)
}
for await (const [id, fee, type] of rows("history", ["player_id", "transfer_fee", "transfer_type"])) {
  if (type === "Transfer") add(id, fee)
  if (type === "Loan") loan(id, fee)
}
for await (const [id, fee, isLoan] of rows("leagues", ["player_id", "fee", "is_loan"])) {
  if (isLoan === "0") add(id, fee)
  if (isLoan === "1") loan(id, fee)
}
// The supplementary export includes youth and reserve transfers but has no loan flag.
for await (const [id, fee, date] of rows("transfers", ["player_id", "transfer_fee", "transfer_date"])) {
  if (date && date <= through && !loanFees.has(`${id}:${Number(fee)}`)) add(id, fee)
}

// Fill the windows after the worldwide archive, including moves between non-Turkish clubs.
const leagues = {
  GB1: "premier-league", TR1: "super-lig", IT1: "serie-a", L1: "bundesliga", ES1: "laliga", FR1: "ligue-1",
  NL1: "eredivisie", PO1: "liga-portugal", BE1: "jupiler-pro-league", SA1: "saudi-pro-league",
  SC1: "scottish-premiership", RU1: "premier-liga", GR1: "super-league-1", UKR1: "premier-liga",
  A1: "bundesliga", C1: "super-league", TS1: "chance-liga", DK1: "superliga", RO1: "superliga",
  SER1: "super-liga-srbije", PL1: "ekstraklasa", NO1: "eliteserien", SE1: "allsvenskan",
  ZYP1: "cyprus-league", BU1: "parva-liga", ISR1: "ligat-haal", AZ1: "premyer-liqa",
  UNG1: "nemzeti-bajnoksag", KR1: "supersport-hnl", GB2: "championship", FR2: "ligue-2",
  L2: "2-bundesliga", IT2: "serie-b", ES2: "laliga2", TR2: "1-lig", MLS1: "major-league-soccer",
  BRA1: "campeonato-brasileiro-serie-a", QSL: "stars-league",
}
// Fetch the full Turkish window back to the earliest playable season, including winter.
for (let season = 1985; season <= currentSeason; season++) {
  for (const [code, slug] of Object.entries(leagues)) {
    if (season < 2024 && code !== "TR1") continue
    const url = `https://www.transfermarkt.com/${slug}/transfers/wettbewerb/${code}/saison_id/${season}`
    const html = await getTransfermarkt(url, `${CACHE}/${code}-${season}.html`)
    const transfers = parseTransfers(html, season)
    if (!transfers.length) throw new Error(`No transfers in ${url}`)
    for (const { player, fee } of transfers) add(player, fee)
    console.log(`[fees] ${season} ${code}: ${transfers.length} transfers`)
  }
}

const write = (name, data) => fs.writeFileSync(`data/player-search/${name}.json`, JSON.stringify(data, null, 2) + "\n")
write("fees", fees)
write("merged", Object.fromEntries(Object.entries(merged).sort()))
write("standalone", Object.fromEntries(Object.entries(standalone).sort()))
console.log(`[fees] ${Object.keys(fees).length} paid players, ${Object.keys(merged).length} shared identities`)
