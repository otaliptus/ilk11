import snapshot from "@/data/superlig/snapshot.json"

// Use the last verified match, even when the daily puzzle is played later.
export const STATS_SEASON = snapshot.season
export const STATS_LABEL = `${STATS_SEASON}/${String(STATS_SEASON + 1).slice(-2)}`
export const STATS_THROUGH = snapshot.through.split("-").reverse().join(".")
