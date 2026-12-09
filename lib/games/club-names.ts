// Names clubs carried in earlier seasons: [club, first season, last season, name used then].
const ERA_NAMES: Array<[number, number, number, string]> = [
  [6890, 2000, 2013, "İstanbul BB"],
  [2944, 2015, 2017, "Osmanlıspor"],
  [10483, 2007, 2007, "Gençlerbirliği OFTAŞ"],
  [19771, 2012, 2016, "Akhisar Belediyespor"],
  [39722, 2018, 2020, "BB Erzurumspor"],
]

export function eraClubName(club: number, season: number): string | undefined {
  return ERA_NAMES.find(([id, from, to]) => id === club && from <= season && season <= to)?.[3]
}

// Clubs whose earlier Süper Lig name is a different name altogether. Labels that cover every season show both.
const FORMER_NAMES: Record<number, string> = { 2944: "Osmanlıspor", 6890: "İstanbul BB", 10483: "Gençlerbirliği OFTAŞ" }

export function bothClubNames(club: number, name: string): string {
  const former = FORMER_NAMES[club]
  return former ? `${name} / ${former}` : name
}
