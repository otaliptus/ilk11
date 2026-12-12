import { buildIlk10StaticData } from "@/lib/ilk10-build"

function getOption(name: string, fallback?: string): string | undefined {
  const args = process.argv.slice(2)
  const idx = args.indexOf(name)
  if (idx === -1) return fallback
  const value = args[idx + 1]
  if (!value || value.startsWith("--")) return fallback
  return value
}

if (process.argv.includes("--help")) {
  console.log(
    [
      "Usage:",
      "  tsx scripts/build-ilk10-daily-json.ts [--start YYYY-MM-DD] [--end YYYY-MM-DD] [--forward-days 400] [--out-dir <path>]",
      "",
      "Defaults:",
      "  Covers at least 2026-02-01..2027-12-31 plus 400 days ahead from today (Europe/Istanbul).",
      "  --out-dir public/data/ilk10",
    ].join("\n")
  )
  process.exit(0)
}

const startDateKey = getOption("--start")
const endDateKey = getOption("--end")
const forwardDaysArg = getOption("--forward-days")
const outDir = getOption("--out-dir")

if (startDateKey && !/^\d{4}-\d{2}-\d{2}$/.test(startDateKey)) {
  console.error(`[build-ilk10-daily-json] invalid --start "${startDateKey}"`)
  process.exit(1)
}

if (endDateKey && !/^\d{4}-\d{2}-\d{2}$/.test(endDateKey)) {
  console.error(`[build-ilk10-daily-json] invalid --end "${endDateKey}"`)
  process.exit(1)
}

const forwardDays = forwardDaysArg ? Number(forwardDaysArg) : undefined
if (forwardDays !== undefined && (!Number.isInteger(forwardDays) || forwardDays <= 0)) {
  console.error(`[build-ilk10-daily-json] invalid --forward-days "${forwardDaysArg}"`)
  process.exit(1)
}

const result = buildIlk10StaticData({
  startDateKey,
  endDateKey,
  forwardDays,
  outDir,
})

console.log(
  `[build-ilk10-daily-json] daily=${result.dailyCount} range=${result.firstDateKey}..${result.lastDateKey} out_dir=${result.outDir}`
)
console.log(
  `[build-ilk10-daily-json] autocomplete player=${result.autocompleteCounts.player} coach=${result.autocompleteCounts.coach} referee=${result.autocompleteCounts.referee} team=${result.autocompleteCounts.team}`
)
