# Player picker data

Normal builds read the committed files in `data/player-search/` and the local Turkish transfer feed in `data/ilk10-sources/transfers.json`. The browser receives sorted rows. Only the European search shards also need each player's position in the full index.

- `fees.json` holds each player's largest recorded single transfer fee in euros, keyed by Transfermarkt player ID. Free moves and missing fees have no weight. We skip identified loans. The supplementary export has no loan flag, so we exclude fees identified as loans for the same player in the other exports. Historical and undisclosed fees can be missing.
- `merged.json` maps old İlk 10 FBref entries to existing Transfermarkt entries. `standalone.json` supplies IDs for ranking when the registry has only an FBref entry. Both use [Reep](https://reep.football/data/) provider links. We skip conflicting IDs. Reviewed exceptions and newer links from [Reep 2026-11-23.1](https://data.reep.football/releases/2026-11-23.1/release.json) live in `data/ilk10/player-corrections.ts`. Preserve the old IDs for replaying saved guesses.
- For equal or missing fees, the build compares total recorded appearances across the game datasets, then Turkish alphabetical order, then ID. Turkish club seasons covered by both datasets count once. Exact names come first in search, followed by word prefixes and then other substring matches.

## Refreshing the snapshot

Run these commands from the repository root with Node 24, curl, unzip and gzip. The bulk inputs are the [worldwide transfer archive](https://www.kaggle.com/datasets/otaviofbrito/soccer-player-transfer-dataset), [transfer history](https://www.kaggle.com/datasets/xfkzujqjvx97n/football-datasets), [league exports](https://github.com/eordo/transfermarkt-data), [supplementary transfers](https://github.com/dcaribou/transfermarkt-datasets) and [Reep's people table](https://github.com/withqwerty/reep). Some sources are updated in place. Review changes before committing the three JSON files.

```sh
mkdir -p pipeline/.cache/fees
cd pipeline/.cache/fees
curl -fLsS 'https://api.kaggle.com/v1/datasets/download/otaviofbrito/soccer-player-transfer-dataset/transfers.csv' -o global.csv.zip
unzip -p global.csv.zip transfers.csv >global.csv
curl -fLsS 'https://api.kaggle.com/v1/datasets/download/xfkzujqjvx97n/football-datasets/transfer_history%2Ftransfer_history.csv' -o history.csv
curl -fLsS 'https://codeload.github.com/eordo/transfermarkt-data/zip/a4541cc607575c9c4b82103cbd742147b5d52538' -o leagues.zip
unzip -p leagues.zip '*.csv' >leagues.csv
curl -fLsS 'https://pub-e682421888d945d684bcae8890b0ec20.r2.dev/data/transfers.csv.gz' -o transfers.csv.gz
gzip -dc transfers.csv.gz >transfers.csv
curl -fLsS 'https://raw.githubusercontent.com/withqwerty/reep/0ec59faa5d81615b7a8200ae6121023a3bc14ce3/data/people.csv' -o people.csv
cd ../../..
node pipeline/search/build.mjs
npm run games:build
npm run data:build-ilk10-daily
```

The first run also caches [Transfermarkt's season tables](https://www.transfermarkt.com/super-lig/transfers/wettbewerb/TR1/saison_id/2026) for the Süper Lig from 1985/86 and other selected leagues from 2024/25. The final season comes from `data/superlig/snapshot.json`. Pass `--refresh` to re-fetch all the HTML tables. Download updated CSV inputs separately.
