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
