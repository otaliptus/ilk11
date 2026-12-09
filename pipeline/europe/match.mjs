// Matches FootballSquads players (name, date of birth) to Transfermarkt ids.
// FootballSquads often uses short or known names (Belletti, Deco), so a shared name token with the same date of birth
// is enough; candidates come from the transfermarkt-datasets players and Wikidata births (by Transfermarkt id and by date).

const LETTERS = { ø: "o", æ: "ae", ß: "ss", ł: "l", đ: "d", ð: "d", ı: "i", œ: "oe", þ: "th", ħ: "h" }
const PARTICLES = new Set(["de", "da", "do", "dos", "das", "del", "della", "der", "den", "van", "von", "les", "jr", "bin"])

// Lower case without accents.
export function fold(name) {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[øæßłđðıœþħ]/g, (letter) => LETTERS[letter])
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
}

export const tokens = (name) => fold(name).split(" ").filter((token) => token.length >= 3 && !PARTICLES.has(token))

const sameToken = (a, b) => a === b || (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a)))

// Name tokens two names share. A token counts when it is a last name on one side or one name is a single word, so two
// first names do not (Erik Johansson, Erik Berg).
export function shared(a, b) {
  const left = tokens(a)
  const right = tokens(b)
  const counts = (i, j) => left.length === 1 || right.length === 1 || i === left.length - 1 || j === right.length - 1
  return left.filter((token, i) => right.some((other, j) => sameToken(token, other) && counts(i, j))).length
}

function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i]
    for (let j = 1; j <= b.length; j += 1) next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)))
    row = next
  }
  return row[b.length]
}

// A token spelled or transliterated a little differently (Vierinha, Vieirinha; Yeschenko, Yeshchenko).
export function similar(a, b) {
  const right = tokens(b)
  return tokens(a).some((token) => right.some((other) => Math.min(token.length, other.length) >= 4 && distance(token, other) <= 1))
}

// The date and, when it could be read either way, the date with day and month swapped.
const dates = (dob) => {
  const [year, month, day] = dob.split("-")
  return Number(day) <= 12 && day !== month ? [dob, `${year}-${day}-${month}`] : [dob]
}

// people: Map(id → { names: [], dob: [] }); known: Map(club → Map(id → Set(season))) from other sources.
// → { find(player, club) → { id, tier } | null }. `skip`: a season whose evidence does not count (when measuring it).
/** @param {number | null} [skip] */
export function matcher(people, known, skip = null) {
  const byDob = new Map()
  const byName = new Map()
  for (const [id, person] of people) {
    for (const dob of person.dob) byDob.set(dob, [...(byDob.get(dob) ?? []), id])
    for (const name of person.names) {
      const key = fold(name)
      if (key) byName.set(key, [...new Set([...(byName.get(key) ?? []), id])])
    }
  }
  const atClub = (id, club) => [...(known.get(club)?.get(id) ?? [])].some((season) => season !== skip)
  const best = (ids, score) => {
    const top = Math.max(...ids.map(score))
    const winners = ids.filter((id) => score(id) === top)
    return winners.length === 1 ? winners[0] : null
  }
  function find(player, club) {
    const exact = player.dob ? (byDob.get(player.dob) ?? []) : []
    const swapped = player.dob ? dates(player.dob).slice(1).flatMap((dob) => byDob.get(dob) ?? []) : []
    // 1: same date of birth and a shared name token, or day and month swapped and two tokens or a player known at the
    // club; ties go to a player known at the club, then to the exact date, then to more tokens.
    const tokens = (id) => Math.max(...people.get(id).names.map((name) => shared(player.name, name)))
    const named = [...new Set([...exact, ...swapped])].filter((id) =>
      exact.includes(id) ? tokens(id) > 0 : tokens(id) > 1 || (tokens(id) > 0 && atClub(id, club))
    )
    if (named.length) {
      const id = best(named, (id) => (atClub(id, club) ? 100 : 0) + (exact.includes(id) ? 10 : 0) + tokens(id))
      return id === null ? null : { id, tier: 1 }
    }
    // 2: same date of birth and a name token spelled a little differently.
    const spelled = exact.filter((id) => people.get(id).names.some((name) => similar(player.name, name)))
    if (spelled.length) {
      const id = best(spelled, (id) => (atClub(id, club) ? 1 : 0))
      return id === null ? null : { id, tier: 2 }
    }
    // 3: the same full name, known at the club, born within a year.
    const year = player.dob ? Number(player.dob.slice(0, 4)) : null
    const close = (id) => year === null || !people.get(id).dob.length || people.get(id).dob.some((dob) => Math.abs(Number(dob.slice(0, 4)) - year) <= 1)
    const same = (byName.get(fold(player.name)) ?? []).filter((id) => atClub(id, club) && close(id))
    if (same.length === 1) return { id: same[0], tier: 3 }
    return null
  }
  return { find }
}

// Candidates: id → { names, dob, nat, pos } from the dataset's players (Map), Wikidata births ({ ids }) and
// other names by id (Map id → [name]). The first name is the one shown.
export function candidates(dataset, births, names = new Map()) {
  const people = new Map()
  const add = (id, list, dob, nat, pos) => {
    const person = people.get(id) ?? { names: [], dob: [], nat: [], pos: "" }
    for (const name of list) if (name && !person.names.includes(name)) person.names.push(name)
    for (const date of dob) if (date && !person.dob.includes(date)) person.dob.push(date)
    if (!person.nat.length) person.nat = nat.filter(Boolean)
    person.pos ||= pos
    people.set(id, person)
  }
  for (const [id, player] of dataset) add(id, [player.name], [player.dob], player.nat, player.pos)
  for (const [id, list] of names) add(id, list, [], [], "")
  for (const [id, birth] of Object.entries(births.ids)) add(Number(id), [birth.name, ...birth.alts], birth.dob, [birth.nat], "")
  return people
}

const POSITIONS = { G: "Goalkeeper", D: "Defender", M: "Midfield", F: "Attack" }

// FootballSquads rows [{ club, season, name, pos, dob }] → squads Map("club season" → [{ id, name, nat, pos, apps: null }])
// and counts by tier. Players without a Transfermarkt id are kept when they are at two or more of the clubs.
export function footballsquadsSquads(rows, people, known) {
  const { find } = matcher(people, known)
  const found = rows.map((row) => find(row, row.club))
  const persons = unmatchedPersons(rows.filter((_, index) => !found[index]))
  const counts = { rows: rows.length, tier1: 0, tier2: 0, tier3: 0, synthetic: 0, dropped: 0 }
  const squads = new Map()
  rows.forEach((row, index) => {
    let player
    if (found[index]) {
      counts[`tier${found[index].tier}`] += 1
      const person = people.get(found[index].id)
      player = { id: found[index].id, name: person.names[0], nat: person.nat, pos: person.pos || POSITIONS[row.pos] || "" }
    } else {
      const person = persons.get(`${row.name}|${row.dob}`)
      if (!person) {
        counts.dropped += 1
        return
      }
      counts.synthetic += 1
      player = { id: person.id, name: person.name, nat: [], pos: POSITIONS[row.pos] ?? "" }
    }
    const key = `${row.club} ${row.season}`
    const squad = squads.get(key) ?? []
    if (!squad.some((other) => other.id === player.id)) squad.push({ ...player, apps: null })
    squads.set(key, squad)
  })
  return { squads, counts }
}

// A stable id for a player without a Transfermarkt id: negative, so it never meets one. FNV-1a of name and birth date.
export function syntheticId(name, dob) {
  let hash = 0x811c9dc5
  for (const char of `${fold(name)}|${dob}`) {
    hash ^= char.codePointAt(0)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return -(hash % 2_000_000_000) - 1
}

// Unmatched players: [{ club, name, dob }]. The same date of birth and a shared name token is one person.
// → Map("name|dob" of each row → { id, name }) for persons at two or more clubs; the id comes from their
// alphabetically first name.
export function unmatchedPersons(rows) {
  const groups = []
  const byDob = new Map()
  for (const row of rows) {
    if (!row.dob) continue
    const list = byDob.get(row.dob) ?? []
    let group = list.find((other) => other.names.some((name) => shared(row.name, name)))
    if (!group) {
      group = { names: [], clubs: new Set(), dob: row.dob }
      list.push(group)
      groups.push(group)
      byDob.set(row.dob, list)
    }
    if (!group.names.includes(row.name)) group.names.push(row.name)
    group.clubs.add(row.club)
  }
  const persons = new Map()
  const ids = new Map()
  for (const group of groups) {
    if (group.clubs.size < 2) continue
    const name = [...group.names].sort((a, b) => fold(a).localeCompare(fold(b)) || a.localeCompare(b))[0]
    const id = syntheticId(name, group.dob)
    if (ids.has(id) && ids.get(id) !== `${fold(name)}|${group.dob}`) throw new Error(`synthetic id ${id} used twice`)
    ids.set(id, `${fold(name)}|${group.dob}`)
    for (const other of group.names) persons.set(`${other}|${group.dob}`, { id, name })
  }
  return persons
}
