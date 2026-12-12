// Both the season importers and the draft generators receive sorted numeric
// stats. Display labels may also contain a season or club, or be rounded.
/**
 * @template T
 * @param {T[]} rows
 * @param {(entry: T) => number} stat
 */
export function throughTenth(rows, stat) {
  if (rows.length <= 10) return rows
  const cutoff = stat(rows[9])
  let end = 10
  while (end < rows.length && stat(rows[end]) === cutoff) end++
  return rows.slice(0, end)
}

/**
 * @param {import("../../types/ilk10").Ilk10Answer[]} answers
 * @param {number[]} stats
 */
export function tenSlots(answers, stats) {
  if (answers.length <= 10) return answers
  const first = stats.indexOf(stats[9])
  const slots = answers.slice(0, 10)
  slots[first] = { ...slots[first], cutoffAlternatives: answers.slice(10) }
  return slots
}
