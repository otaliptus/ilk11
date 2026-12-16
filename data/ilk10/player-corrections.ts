import verifiedIds from "@/data/player-search/merged.json"

// The registry includes both FBref and Transfermarkt records. Keep one
// selectable identity for each confirmed pair and resolve older saved IDs.
export const ILK10_MERGED_PLAYER_IDS = new Map([
  ...Object.entries(verifiedIds),
  // Additional provider links from Reep 2026-11-23.1. Elmas uses the registry's
  // sourceIds.fbref (cf007308). Nanu also resolves the older conflicting link.
  ["player:fbref-d9b9b71a-eulanio-angelo-chipela-gomes", "player:tm-historical-291399-nanu"],
  ["player:fbref-f7288611-abdoul-sissoko", "player:tm-historical-83368-abdoul-wahid-sissoko"],
  ["player:fbref-77b8d8f1-andre-biyogo-poko", "player:tm-historical-170767-andre-poko"],
  ["player:fbref-cb52817d-emerson", "player:tm-historical-39073-emerson-conceicao"],
  ["player:fbref-7be10378-mootez-nourani", "player:tm-historical-1176866-motez-nourani"],
  ["player:fbref-2a96dc7c-elif-elmas", "player:tm-historical-400489-eljif-elmas"],
  // Transfermarkt sourceIds on the corresponding İlk 10 answers.
  ["player:fbref-b2dea386-alex-de-souza", "player:tm-historical-18537-alex"],
  ["player:fbref-3fd41369-eduard-rroca", "player:tm-historical-289228-eduart-rroca"],
  ["player:fbref-d2800f47-irfan-kahveci", "player:tm-historical-216603-irfan-can-kahveci"],
  ["player:fbref-6510079f-mert-yandas", "player:tm-306462-mert-hakan-yandas"],
  ["player:fbref-e2f16dcc-nene-dorgeles", "player:tm-historical-671591-dorgeles-nene"],
  ["player:fbref-33bd3dae-dimitris-pelkas", "player:tm-historical-212832-dimitrios-pelkas"],
  ["player:fbref-0d0828e8-moestafa-el-kabir", "player:tm-historical-45513-mostapha-el-kabir"],
])
