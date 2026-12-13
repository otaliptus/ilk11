// The registry includes both FBref and Transfermarkt records. Keep one
// selectable identity for each confirmed pair and resolve older saved IDs.
export const ILK10_MERGED_PLAYER_IDS = new Map([
  ["player:fbref-d2800f47-irfan-kahveci", "player:tm-historical-216603-irfan-can-kahveci"],
  ["player:fbref-6510079f-mert-yandas", "player:tm-306462-mert-hakan-yandas"],
  ["player:fbref-e2f16dcc-nene-dorgeles", "player:tm-historical-671591-dorgeles-nene"],
  ["player:fbref-33bd3dae-dimitris-pelkas", "player:tm-historical-212832-dimitrios-pelkas"],
  ["player:fbref-0d0828e8-moestafa-el-kabir", "player:tm-historical-45513-mostapha-el-kabir"],
])

// League appearances under İsmail Kartal in 2026/27 missing from the
// historical player export, plus search terms missing from older entries.
export const ILK10_PLAYER_UPDATES = [
  { id: "player:tm-532826-mason-greenwood", label: "Mason Greenwood" },
  { id: "player:tm-96341-romelu-lukaku", label: "Romelu Lukaku" },
  { id: "player:tm-177476-nathan-ake", label: "Nathan Aké" },
  { id: "player:tm-1113451-kojo-oppong", label: "Kojo Oppong", aliases: ["Kojo Peprah Oppong"] },
  { id: "player:tm-historical-216603-irfan-can-kahveci", label: "İrfan Can Kahveci" },
  { id: "player:tm-historical-258626-talisca", label: "Anderson Talisca", aliases: ["Talisca"] },
  { id: "player:tm-historical-256267-vedat-muriqi", label: "Vedat Muriqi", aliases: ["Vedat Muriç", "Muriç"] },
]
