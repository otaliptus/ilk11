// The competition selector on each club's stats page lists its Cup seasons in all divisions.
export function cupSeasons(html, from, to) {
  const values = html.matchAll(/<option\b[^>]*\bvalue=["']TRP&(?:amp;)?(\d{4})["']/gi)
  const seasons = new Set()
  for (const [, value] of values) {
    const season = Number(value)
    if (season >= from && season <= to) seasons.add(season)
  }
  return [...seasons].sort((a, b) => a - b)
}

// Use the last top-flight season of each club as a stable page for discovery.
export function clubSeasons(tables) {
  const latest = new Map()
  for (const { season, rows } of tables) {
    for (const { club } of rows) {
      const id = Number(club)
      latest.set(id, Math.max(season, latest.get(id) ?? season))
    }
  }
  return latest
}

export function refreshSeason(tables) {
  const index = process.argv.indexOf("--refresh")
  if (index < 0) return null
  const season = Number(process.argv[index + 1])
  if (season !== tables.at(-1).season) throw new Error("Expected the latest season")
  return season
}
